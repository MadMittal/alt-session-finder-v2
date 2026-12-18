import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, ctx, next) {
    if (specifier === 'next/server' || specifier === 'next/headers') {
      return next(`${specifier}.js`, ctx);
    }
    return next(specifier, ctx);
  },
});

const { toPublicDataset, invalidateDatasetCache } = await import('../lib/sheets.js');
const { requireAdmin } = await import('../lib/supabase/admin-auth.js');
const settingsRoute = await import('../app/api/admin/settings/route.js');
const termsRoute = await import('../app/api/admin/terms/route.js');
const verifyRoute = await import('../app/api/admin/sheets/verify/route.js');
const csvRoute = await import('../app/api/admin/csv/import/route.js');
const mappingsRoute = await import('../app/api/admin/mappings/route.js');
const adminsRoute = await import('../app/api/admin/admins/route.js');
const bootstrapRoute = await import('../app/api/bootstrap/route.js');

function startMockSupabaseServer(state) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    const token = auth.replace(/^Bearer\s+/i, '').trim();

    if (url.pathname === '/auth/v1/user') {
      if (token === 'admin-token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'admin-uuid-1', email: 'admin@example.com' }));
        return;
      }
      if (token === 'student-token') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'student-uuid-1', email: 'student@example.com' }));
        return;
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Invalid JWT' }));
      return;
    }

    if (url.pathname === '/rest/v1/admin_users') {
      const userIdFilter = url.searchParams.get('user_id') || '';
      const isAdmin = userIdFilter === 'eq.admin-uuid-1';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          isAdmin ? { user_id: 'admin-uuid-1', email: 'admin@example.com', role: 'admin' } : null
        )
      );
      return;
    }

    if (url.pathname === '/rest/v1/app_settings') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(state.appSettings));
      return;
    }

    if (url.pathname === '/rest/v1/terms') {
      const isSingle = (req.headers.accept || '').includes('application/vnd.pgrst.object+json');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(isSingle ? state.term : [state.term]));
      return;
    }

    if (url.pathname === '/rest/v1/course_master_mappings') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: `Unhandled mock path: ${url.pathname}` }));
  });

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test('toPublicDataset strips rawText from sessions', () => {
  const pub = toPublicDataset({
    meta: { version: 1 },
    courses: [{ name: 'Prod Lab', maxNo: 1 }],
    sessions: [
      { id: '1', course: 'Prod Lab', rawText: 'secret-raw', zoomLink: 'https://zoom.us/j/123' },
    ],
  });
  assert.equal(pub.sessions.length, 1);
  assert.equal('rawText' in pub.sessions[0], false);
  assert.equal(pub.sessions[0].zoomLink, 'https://zoom.us/j/123');
});

test('All /api/admin/* handlers enforce requireAdmin (401/403 without valid admin auth) and bootstrap strips zoomLink when show_zoom_links=false', async () => {
  const prevEnv = {
    url: process.env.NEXT_PUBLIC_SUPABASE_URL,
    anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };

  const state = {
    appSettings: {
      id: 1,
      show_quizzes: false,
      show_tests: false,
      show_edterm: false,
      show_zoom_links: false,
      updated_at: '2026-06-01T00:00:00Z',
    },
    term: {
      id: 'term-uuid-1',
      name: 'Term 3',
      code: 'T3',
      schedule_sheet_id: '1esfFF_aoab5VoxNUg7IWLqYgwO-sEJUDtVIQ1k78Olk',
      schedule_tab_name: 'C7 PreLMS T3',
      zoom_sheet_id: '1q0bLvItgsp4pa79oON8qV8FHS5Z6vVhOwKy43jfi-ao',
      zoom_tab_name: 'Term 3 Zoom links',
      is_active: true,
    },
  };

  const { server, baseUrl } = await startMockSupabaseServer(state);
  process.env.NEXT_PUBLIC_SUPABASE_URL = baseUrl;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'mock-anon-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-key';

  try {
    // 1. Direct requireAdmin checks
    const badReq = new Request(`${baseUrl}/api/admin/settings`, {
      headers: { Authorization: 'Bearer invalid-token' },
    });
    const unauth = await requireAdmin(badReq);
    assert.equal(unauth.ok, false);
    assert.equal(unauth.status, 401);

    const nonAdminReq = new Request(`${baseUrl}/api/admin/settings`, {
      headers: { Authorization: 'Bearer student-token' },
    });
    const forbidden = await requireAdmin(nonAdminReq);
    assert.equal(forbidden.ok, false);
    assert.equal(forbidden.status, 403);

    const adminReq = new Request(`${baseUrl}/api/admin/settings`, {
      headers: { Authorization: 'Bearer admin-token' },
    });
    const authorized = await requireAdmin(adminReq);
    assert.equal(authorized.ok, true);
    assert.equal(authorized.status, 200);

    // 2. Every /api/admin/* route handler rejects invalid token (401) and non-admin token (403)
    const adminRoutes = [
      { name: 'GET /api/admin/settings', fn: settingsRoute.GET, method: 'GET', path: '/api/admin/settings' },
      { name: 'PATCH /api/admin/settings', fn: settingsRoute.PATCH, method: 'PATCH', path: '/api/admin/settings', body: { show_quizzes: true } },
      { name: 'GET /api/admin/terms', fn: termsRoute.GET, method: 'GET', path: '/api/admin/terms' },
      { name: 'POST /api/admin/terms', fn: termsRoute.POST, method: 'POST', path: '/api/admin/terms', body: { name: 'T4', schedule_sheet_id: 'abc' } },
      { name: 'PATCH /api/admin/terms', fn: termsRoute.PATCH, method: 'PATCH', path: '/api/admin/terms', body: { id: '1', name: 'T4' } },
      { name: 'POST /api/admin/sheets/verify', fn: verifyRoute.POST, method: 'POST', path: '/api/admin/sheets/verify', body: { sheetId: 'abc', tabName: 'Tab' } },
      { name: 'POST /api/admin/csv/import', fn: csvRoute.POST, method: 'POST', path: '/api/admin/csv/import', body: { type: 'courses', csvText: 'name\nA', dryRun: true } },
      { name: 'GET /api/admin/mappings', fn: mappingsRoute.GET, method: 'GET', path: '/api/admin/mappings' },
      { name: 'PUT /api/admin/mappings', fn: mappingsRoute.PUT, method: 'PUT', path: '/api/admin/mappings', body: { termId: 't1', mappings: [] } },
      { name: 'GET /api/admin/admins', fn: adminsRoute.GET, method: 'GET', path: '/api/admin/admins' },
      { name: 'POST /api/admin/admins', fn: adminsRoute.POST, method: 'POST', path: '/api/admin/admins', body: { email: 'new@example.com' } },
      { name: 'DELETE /api/admin/admins', fn: adminsRoute.DELETE, method: 'DELETE', path: '/api/admin/admins?userId=u1' },
    ];

    for (const r of adminRoutes) {
      for (const [token, expectedStatus] of [['invalid-token', 401], ['student-token', 403]]) {
        const req = new Request(`http://localhost${r.path}`, {
          method: r.method,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          ...(r.body ? { body: JSON.stringify(r.body) } : {}),
        });
        const res = await r.fn(req);
        assert.equal(res.status, expectedStatus, `${r.name} should return ${expectedStatus} for ${token}`);
      }
    }

    // 3. Valid admin token succeeds on GET /api/admin/settings
    const okSettingsRes = await settingsRoute.GET(
      new Request('http://localhost/api/admin/settings', {
        headers: { Authorization: 'Bearer admin-token' },
      })
    );
    assert.equal(okSettingsRes.status, 200);
    const okSettingsJson = await okSettingsRes.json();
    assert.equal(okSettingsJson.settings.show_zoom_links, false);

    // 4. GET /api/bootstrap strips zoomLink when show_zoom_links is false
    invalidateDatasetCache();
    const bootRes = await bootstrapRoute.GET(new Request('http://localhost/api/bootstrap?refresh=1'));
    assert.equal(bootRes.status, 200);
    const bootJson = await bootRes.json();
    assert.equal(bootJson.settings.show_zoom_links, false);
    assert.ok(bootJson.dataset.sessions.length > 0);
    assert.equal(
      bootJson.dataset.sessions.every(s => s.zoomLink === null),
      true,
      'Every session zoomLink must be null when show_zoom_links is false'
    );

    // 5. Supabase client uses cache: 'no-store' and reflects show_zoom_links=true immediately
    const { createServiceRoleClient } = await import('../lib/supabase/server.js');
    const seenCaches = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (url, init = {}) => {
      if (String(url).startsWith(baseUrl)) seenCaches.push(init.cache);
      return origFetch(url, init);
    };
    try {
      state.appSettings.show_zoom_links = true;
      const { client } = createServiceRoleClient();
      const { data: freshSettings } = await client.from('app_settings').select('*').eq('id', 1).maybeSingle();
      assert.equal(freshSettings.show_zoom_links, true);
      assert.ok(seenCaches.length > 0 && seenCaches.every(c => c === 'no-store'));

      const bootOnRes = await bootstrapRoute.GET(new Request('http://localhost/api/bootstrap?refresh=1'));
      assert.equal(bootOnRes.status, 200);
      const bootOnJson = await bootOnRes.json();
      assert.equal(bootOnJson.settings.show_zoom_links, true);
      assert.equal(bootOnJson.zoomStatus.enabled, true);
      assert.ok(
        bootOnJson.dataset.sessions.some(s => Boolean(s.zoomLink)),
        'At least one session should have a zoomLink once show_zoom_links is turned back on'
      );
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    server.close();
    if (prevEnv.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = prevEnv.url;
    if (prevEnv.anon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevEnv.anon;
    if (prevEnv.service === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevEnv.service;
  }
});
