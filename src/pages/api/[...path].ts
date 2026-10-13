/**
 * src/pages/api/[...path].ts
 * --------------------------
 * Future-proof catch-all API proxy:
 * If the boss adds any new /api/* endpoints in ChatGPT in the future,
 * this route automatically forwards them to his ChatGPT sandbox.
 */

import type { APIRoute } from 'astro';
import { proxyBossAssetOrRequest } from '@/lib/boss-sync';

export const prerender = false;

export const ALL: APIRoute = async ({ request, url }) => {
  const res = await proxyBossAssetOrRequest(request, url);
  if (res) return res;
  return new Response(JSON.stringify({ ok: false, error: 'Upstream API unavailable' }), {
    status: 502,
    headers: { 'Content-Type': 'application/json' },
  });
};
