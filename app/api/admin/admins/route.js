import { NextResponse } from 'next/server';
import { requireAdmin } from '../../../../lib/supabase/admin-auth.js';
import { createServiceRoleClient } from '../../../../lib/supabase/server.js';

export const dynamic = 'force-dynamic';

const VALID_ROLES = new Set(['admin', 'super_admin']);

export async function GET(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { data, error } = await auth.supabase
    .from('admin_users')
    .select('user_id, email, role, created_at')
    .order('created_at', { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: `Failed to load admins: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    admins: data || [],
    currentRole: auth.admin.role || 'admin',
  });
}

export async function POST(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (auth.admin.role !== 'super_admin') {
    return NextResponse.json(
      { error: 'Forbidden: only a super_admin can add or update administrators.' },
      { status: 403 }
    );
  }

  const serviceRes = createServiceRoleClient();
  if (!serviceRes.client) {
    return NextResponse.json(
      { error: serviceRes.error || 'SUPABASE_SERVICE_ROLE_KEY is required to manage admin users.' },
      { status: 503 }
    );
  }
  const service = serviceRes.client;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const email = String(body?.email || '').trim().toLowerCase();
  const password = body?.password ? String(body.password) : '';
  if (body?.role !== undefined && !VALID_ROLES.has(body.role)) {
    return NextResponse.json(
      { error: 'Invalid role. Allowed roles: admin, super_admin.' },
      { status: 400 }
    );
  }
  const role = body?.role ?? 'admin';

  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'A valid email address is required.' }, { status: 400 });
  }
  if (password && password.length < 6) {
    return NextResponse.json(
      { error: 'Password must be at least 6 characters when provided.' },
      { status: 400 }
    );
  }

  let targetUser = null;
  let page = 1;
  while (true) {
    const { data: listData, error: listErr } = await service.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (listErr) {
      return NextResponse.json(
        { error: `Failed to look up Auth users: ${listErr.message}` },
        { status: 500 }
      );
    }
    const users = listData?.users || [];
    targetUser = users.find((u) => String(u.email || '').toLowerCase() === email) || null;
    if (targetUser || users.length < 1000) break;
    page++;
  }
  let createdAuthUser = false;

  if (!targetUser) {
    if (password) {
      const { data: created, error: createErr } = await service.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (createErr || !created?.user) {
        return NextResponse.json(
          { error: `Failed to create Auth user: ${createErr?.message || 'Unknown error'}` },
          { status: 400 }
        );
      }
      targetUser = created.user;
      createdAuthUser = true;
    } else {
      const { data: invited, error: inviteErr } = await service.auth.admin.inviteUserByEmail(email);
      if (inviteErr || !invited?.user) {
        return NextResponse.json(
          {
            error: `User not found in Auth and invite failed (${inviteErr?.message || 'Unknown error'}). Provide an initial password (6+ chars) to create their account directly.`,
          },
          { status: 400 }
        );
      }
      targetUser = invited.user;
      createdAuthUser = true;
    }
  }

  const { data: saved, error: upsertErr } = await service
    .from('admin_users')
    .upsert(
      {
        user_id: targetUser.id,
        email,
        role,
      },
      { onConflict: 'user_id' }
    )
    .select('user_id, email, role, created_at')
    .single();

  if (upsertErr) {
    return NextResponse.json(
      { error: `Failed to save admin_users record: ${upsertErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      admin: saved,
      createdAuthUser,
    },
    { status: createdAuthUser ? 201 : 200 }
  );
}

export async function DELETE(request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (auth.admin.role !== 'super_admin') {
    return NextResponse.json(
      { error: 'Forbidden: only a super_admin can remove administrators.' },
      { status: 403 }
    );
  }

  const url = new URL(request.url);
  let userId = url.searchParams.get('userId') || '';
  if (!userId) {
    try {
      const body = await request.json();
      userId = String(body?.userId || '').trim();
    } catch {
      userId = '';
    }
  }

  if (!userId) {
    return NextResponse.json({ error: 'userId is required.' }, { status: 400 });
  }
  if (userId === auth.user.id) {
    return NextResponse.json(
      { error: 'You cannot remove your own administrator access.' },
      { status: 400 }
    );
  }

  const { data: target } = await auth.supabase
    .from('admin_users')
    .select('user_id, role')
    .eq('user_id', userId)
    .maybeSingle();

  if (!target) {
    return NextResponse.json({ error: 'Administrator not found.' }, { status: 404 });
  }

  if (target.role === 'super_admin') {
    const { count } = await auth.supabase
      .from('admin_users')
      .select('*', { count: 'exact', head: true })
      .eq('role', 'super_admin');
    if ((count || 0) <= 1) {
      return NextResponse.json(
        { error: 'Cannot remove the last super_admin.' },
        { status: 400 }
      );
    }
  }

  const { error } = await auth.supabase.from('admin_users').delete().eq('user_id', userId);
  if (error) {
    return NextResponse.json(
      { error: `Failed to remove administrator: ${error.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, removedUserId: userId });
}
