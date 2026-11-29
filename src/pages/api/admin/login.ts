/**
 * POST /api/admin/login
 * GET  /api/admin/login?logout=1
 * ------------------------------
 * Supports both Master Admin login and Employee / Crew PIN login.
 */

export const prerender = false;

import type { APIContext } from 'astro';
import { getEnv } from '@/lib/cf-env';
import { authenticateCredentials } from '@/lib/admin';

export async function GET({ url, cookies, redirect }: APIContext) {
  if (url.searchParams.get('logout') === '1') {
    cookies.delete('mz_admin', { path: '/' });
    return redirect('/admin/login');
  }
  return redirect('/admin/login');
}

export async function POST({ request, cookies, locals }: APIContext) {
  const env = getEnv(locals);
  const kv = env?.JOBS;

  const rlKv = env?.SESSION || env?.JOBS;
  if (rlKv && typeof rlKv.get === 'function' && typeof rlKv.put === 'function') {
    const clientIp = request.headers.get('cf-connecting-ip')?.trim() || 'unknown';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clientIp));
    const ipHash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 24);
    const bucket = Math.floor(Date.now() / 600_000);
    const rlKey = `rl:admin_login:${ipHash}:${bucket}`;
    const count = Number((await rlKv.get(rlKey).catch(() => null)) || '0') + 1;
    await rlKv.put(rlKey, String(count), { expirationTtl: 600 }).catch(() => {});
    if (count > 10) {
      return new Response(
        JSON.stringify({ ok: false, error: '尝试次数过多，请 10 分钟后再试' }),
        { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '600' } }
      );
    }
  }

  let body: { username?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: '请求格式错误 (Bad JSON)' }), { status: 400 });
  }

  const username = String(body.username || '').trim();
  const password = String(body.password || '').trim();

  const auth = await authenticateCredentials(kv, env, username, password);
  if (!auth) {
    return new Response(
      JSON.stringify({ ok: false, error: '账号或密码/PIN码错误，请重试' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );
  }

  // Set HTTP-only session cookie valid for 14 days
  cookies.set('mz_admin', auth.cookieValue, {
    path: '/',
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 14,
  });

  return new Response(
    JSON.stringify({
      ok: true,
      session: auth.session,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
