'use client';

import { useState } from 'react';

export default function ZoomButtons({ zoomLink, showZoomLinks, label = 'Join Zoom' }) {
  const [copied, setCopied] = useState(false);

  if (!showZoomLinks || !zoomLink) {
    return null;
  }

  async function handleCopy() {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(zoomLink);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = zoomLink;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  return (
    <div className="session-actions">
      <a
        href={zoomLink}
        target="_blank"
        rel="noopener noreferrer"
        className="btn btn-zoom btn-sm"
        title={`Open Zoom link: ${zoomLink}`}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polygon points="23 7 16 12 23 17 23 7" />
          <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
        </svg>
        {label}
      </a>
      <button
        type="button"
        onClick={handleCopy}
        className={`btn btn-copy btn-sm ${copied ? 'is-copied' : ''}`}
        title="Copy Zoom link"
      >
        {copied ? 'Copied' : 'Copy Link'}
      </button>
    </div>
  );
}
