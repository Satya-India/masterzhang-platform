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
