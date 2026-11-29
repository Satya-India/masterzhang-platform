import { readBoundedBody, validateInput, INPUT_CHARACTER_LIMIT } from '../../lib/text-policy.mjs';
/**
 * Astro Server Proxy for NEXUS Moving: src/pages/api/chat.ts
 * Signs X-Project-Context v2 server-side + binds tamper-resistant HttpOnly session cookie (_mcb_sid)
 * so refresh, parallel tabs, or client JSON edits cannot bypass the 5-message limit.
 */
import type { APIRoute } from 'astro';
import { getEnv } from '@/lib/cf-env';

export const prerender = false;

async function hmacHex(secret: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyHmacHex(secret: string, msg: string, macHex: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(macHex)) return false;
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    sigBytes[i] = parseInt(macHex.slice(i * 2, i * 2 + 2), 16);
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(msg));
}

async function signContextV2(secret: string, pathname: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const digestBuf = await crypto.subtle.digest('SHA-256', enc.encode(rawBody));
  const bodyHash = Array.from(new Uint8Array(digestBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  const ts = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const canonical = `k1.nexus-moving.${ts}.${nonce}.POST:${pathname}:${bodyHash}`;
  const mac = await hmacHex(secret, canonical);
  return `v2.k1.nexus-moving.${ts}.${nonce}.${mac}`;
}

async function resolveSignedSessionCookie(
  secret: string,
  cookieHeader: string,
  isHttps: boolean
): Promise<{ sid: string; setCookie?: string }> {
  const m = cookieHeader.match(/(?:^|;\s*)_mcb_sid=([^;]+)/);
  const nowSec = Math.floor(Date.now() / 1000);
  if (m?.[1]) {
    try {
      const [sid, expStr, mac] = decodeURIComponent(m[1]).split('.');
      const exp = Number(expStr);
      if (sid && exp > nowSec && mac && (await verifyHmacHex(secret, `${sid}.${exp}`, mac))) {
        return { sid };
      }
    } catch {}
  }
  const sid = `nxm-${crypto.randomUUID()}`;
  const exp = nowSec + 43200;
  const mac = await hmacHex(secret, `${sid}.${exp}`);
  const cookieVal = encodeURIComponent(`${sid}.${exp}.${mac}`);
  return {
    sid,
    setCookie: `_mcb_sid=${cookieVal}; HttpOnly${isHttps ? '; Secure' : ''}; SameSite=Lax; Path=/; Max-Age=43200`,
  };
}

export const POST: APIRoute = async ({ request, locals }) => {
  const env = getEnv(locals);
  let kvEmergencyDisabled = false;
  if (env.CHATBOT_ENABLED === 'true' && env.SESSION?.get) {
    try {
      kvEmergencyDisabled = (await env.SESSION.get('chatbot_emergency_disabled')) === '1';
    } catch {}
  }
  if (env.CHATBOT_ENABLED !== 'true' || kvEmergencyDisabled) {
    return new Response(JSON.stringify({ error: 'NEXUS Moving assistant is currently disabled' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  const masterOrigin = String(env.MASTER_CHATBOT_ORIGIN || 'https://chatbot.sinotradelink.com').trim();
  if (env.CHATBOT_STAGING_ONLY === 'true' && new URL(masterOrigin).hostname === 'chatbot.sinotradelink.com') {
    return Response.json({ error: 'Staging Hub is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
  const secret = String(env.PROJECT_CONTEXT_SECRET || '');
  if (!secret) {
    return new Response(JSON.stringify({ error: 'Chatbot context signing not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
    });
  }

  let rawBody: string;
  try { rawBody = await readBoundedBody(request); }
  catch { return Response.json({ error: 'Payload too large' }, { status: 413, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } }); }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  }

  const isHttps = new URL(request.url).protocol === 'https:';
  const sess = await resolveSignedSessionCookie(secret, request.headers.get('Cookie') || '', isHttps);
  const isHandoverClick = parsed?.action === 'handover-click';
  const inputError = isHandoverClick ? null : validateInput(parsed?.message, typeof parsed?.locale === 'string' ? parsed.locale : 'en');
  if (inputError) return Response.json({ error: inputError, reason: 'INVALID_MESSAGE', inputCharacterLimit: INPUT_CHARACTER_LIMIT }, { status: 400, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
  const upstreamPath = isHandoverClick ? '/api/chat/handover-click' : '/api/chat';
  const forwardedIp = request.headers.get('CF-Connecting-IP') || '';
  const sanitizedPayload = JSON.stringify(
    isHandoverClick
      ? { projectId: 'nexus-moving', serverSessionId: sess.sid, locale: parsed.locale, channel: parsed.channel }
      : { locale: parsed.locale, message: parsed.message, requestId: parsed.requestId, clientIp: forwardedIp, projectId: 'nexus-moving', serverSessionId: sess.sid }
  );
  const signedCtx = await signContextV2(secret, upstreamPath, sanitizedPayload);

  const masterUrl = `${masterOrigin}${upstreamPath}`;
  const clientUa = request.headers.get('User-Agent') || '';
  const upstreamRes = await fetch(masterUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Project-Context': signedCtx,
      
      ...(clientUa ? { 'X-Client-User-Agent': clientUa.slice(0, 120) } : {}),
    },
    body: sanitizedPayload,
    signal: AbortSignal.timeout(19_000),
  });

  const respText = await upstreamRes.text();
  return new Response(respText, {
    status: upstreamRes.status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      ...(sess.setCookie ? { 'Set-Cookie': sess.setCookie } : {}),
    },
  });
};
