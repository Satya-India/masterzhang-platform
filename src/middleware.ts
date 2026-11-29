/**
 * src/middleware.ts
 * -----------------
 * Astro Middleware that intercepts:
 * 1. Upstream static assets needed by the Boss's ChatGPT Sandbox pages:
 *    - /_next/*
 *    - /site.js
 *    - /bank-logos/*
 *    - /partners/*.png (or any image asset under /partners/)
 *    - /signin-with-chatgpt, /signout-with-chatgpt
 * 2. Client-side RSC navigation requests (RSC: 1 / Accept: text/x-component)
 *    triggered by the Boss's Vinext router on synced pages.
 */

import { defineMiddleware } from 'astro:middleware';
import { proxyBossAssetOrRequest } from '@/lib/boss-sync';

function isBossStaticAssetPath(pathname: string): boolean {
  if (
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/sitemap-index.xml' ||
    /^\/sitemap-[a-z0-9_-]+\.xml$/i.test(pathname)
  ) {
    return false;
  }
  if (
    pathname === '/site.js' ||
    pathname === '/cleaning.js' ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/bank-logos/') ||
    pathname.startsWith('/qr/') ||
    pathname.startsWith('/services/') ||
    pathname.startsWith('/partners/') ||
    pathname === '/signin-with-chatgpt' ||
    pathname === '/signout-with-chatgpt'
  ) {
    return true;
  }
  // Any static asset ending with any file extension (.js, .css, .png, .jpg, .webp, .svg, .json, .wasm, etc.)
  if (/\.[a-z0-9]{1,12}$/i.test(pathname)) {
    return true;
  }
  return false;
}

function isLocalAstroRoute(pathname: string): boolean {
  return (
    pathname.startsWith('/_astro/') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/driver') ||
    pathname.startsWith('/track') ||
    pathname.startsWith('/locations') ||
    pathname.startsWith('/zh/locations') ||
    pathname.startsWith('/api/') ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml' ||
    pathname === '/sitemap-index.xml' ||
    /^\/sitemap-[a-z0-9_-]+\.xml$/i.test(pathname)
  );
}

function withSecurityHeaders(res: Response, pathname: string): Response {
  const headers = new Headers(res.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('X-Frame-Options')) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
  }
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=(), usb=()');
  if (pathname.startsWith('/admin') || pathname.startsWith('/driver') || pathname.startsWith('/track')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;
  const pathname = url.pathname;

  if (isLocalAstroRoute(pathname)) {
    return withSecurityHeaders(await next(), pathname);
  }

  // 1. Proxy Boss static assets (/_next/*, /site.js, /bank-logos/*, /partners/*.png)
  if (isBossStaticAssetPath(pathname)) {
    const proxied = await proxyBossAssetOrRequest(request, url);
    if (proxied) return withSecurityHeaders(proxied, pathname);
  }

  // 2. Proxy RSC client-side router requests from Boss's Vinext app
  const isRscRequest =
    request.headers.get('rsc') === '1' ||
    (request.headers.get('accept') || '').includes('text/x-component');

  if (isRscRequest) {
    const proxied = await proxyBossAssetOrRequest(request, url);
    if (proxied) return withSecurityHeaders(proxied, pathname);
  }

  return withSecurityHeaders(await next(), pathname);
});
