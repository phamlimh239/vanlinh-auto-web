/**
 * Auto-selects the 0đ free API backend:
 *  - Local dev server & Cloudflare Pages (*.pages.dev): same-origin /api
 *  - GitHub Pages (github.io) or custom static host: live Supabase Edge Function (web-api)
 */
const host = window.location.hostname;
const isSameOriginApi =
  host === 'localhost' ||
  host === '127.0.0.1' ||
  host.endsWith('.pages.dev');

export const API_BASE = isSameOriginApi
  ? '/api'
  : 'https://pcwcjzchqxoogtaoenqw.supabase.co/functions/v1/web-api';
