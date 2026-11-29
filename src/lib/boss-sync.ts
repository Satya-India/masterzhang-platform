/**
 * src/lib/boss-sync.ts
 * --------------------
 * Live Astro Sync Engine for the Boss's ChatGPT Sandbox Website:
 *   https://zhang-moving-home-services.linjian375.chatgpt.site
 *
 * Allows the .astro application to automatically mirror every UI, text, pricing,
 * calculator, modal, and page update made by the boss in ChatGPT in real time,
 * while preserving our Astro enhancements:
 *   - Day / Night Mode Toggle & Auto-Time Theme
 *   - Canadian Maple Leaves Scroll Animation
 *   - Live GPS Tracking Map links (/track/[token])
 *   - Smart Admin & Dispatch Center (/admin/dispatch) + Telegram Bot
 */

export const BOSS_UPSTREAM_ORIGIN = 'https://zhang-moving-home-services.linjian375.chatgpt.site';

/**
 * Injected before </body> on synced .astro pages to preserve:
 * 1. Day/Night theme toggle button + dark theme CSS overrides
 * 2. Subtle Canadian Maple Leaves scroll animation
 * 3. Live GPS Tracking Map button inside #trackingResult
 * 4. Smart Admin quick entry link in the footer
 */
function buildAstroEnhancementSnippet(origin: string, defaultLang?: 'zh' | 'en'): string {
  return `
<!-- Astro Live Sync Enhancements (Theme, Maple Leaves, Live GPS & Admin Link) -->
<style id="nexus-astro-live-styles">
  /* Smooth Day / Night transitions */
  html.dark {
    color: #e6f2ed !important;
    background: #071511 !important;
  }
  html.dark body,
  html.dark .platform-page,
  html.dark .payment-page,
  html.dark .customer-account {
    color: #e6f2ed !important;
    background: #071511 !important;
  }
  html.dark .header,
  html.dark .platform-page-header,
  html.dark .payment-header,
  html.dark .account-header {
    background: rgba(9, 25, 20, 0.96) !important;
    border-bottom-color: rgba(45, 95, 78, 0.45) !important;
  }
  html.dark .brand-main,
  html.dark .platform-brand strong,
  html.dark .main-nav a,
  html.dark .team-nav a,
  html.dark .payment-header nav a,
  html.dark .account-header nav a {
    color: #e6f2ed !important;
  }
  html.dark .brand-sub,
  html.dark .platform-brand small {
    color: #8cb5a5 !important;
  }
  html.dark .platform-hub-head h2,
  html.dark .partner-gateway h2,
  html.dark .extra-heading h2,
  html.dark .section-head h2,
  html.dark .platform-feed-title h2,
  html.dark .checkout-title-row h1 {
    color: #f0f9f5 !important;
  }
  html.dark .platform-hub-head p,
  html.dark .extra-heading p,
  html.dark .section-head p,
  html.dark .platform-feed-title p,
  html.dark .checkout-title-row p {
    color: #9ec0b3 !important;
  }
  html.dark .platform-hub-card,
  html.dark .partner-category,
  html.dark .project-card,
  html.dark .package-card,
  html.dark .panel,
  html.dark .summary,
  html.dark .form-card,
  html.dark .story-card,
  html.dark .info,
  html.dark .process-box,
  html.dark .platform-feed-card,
  html.dark .partner-example-card,
  html.dark .payment-summary,
  html.dark .payment-methods,
  html.dark .checkout-status,
  html.dark .payment-lookup,
  html.dark .account-login-card,
  html.dark .team-profile-example,
  html.dark .team-services,
  html.dark .team-reviews,
  html.dark .team-booking,
  html.dark .team-share-card,
  html.dark .appointment-dialog {
    background: #0d221c !important;
    border-color: rgba(56, 114, 94, 0.45) !important;
    color: #e4f2ec !important;
  }
  html.dark .project-card-main h3,
  html.dark .platform-hub-card h3,
  html.dark .partner-category h3,
  html.dark .package-card h3,
  html.dark .story-card h3,
  html.dark .panel h3,
  html.dark .summary-head h3,
  html.dark .total strong,
  html.dark .info h3,
  html.dark .process-box h3 {
    color: #f2fbf7 !important;
  }
  html.dark .project-card-main p,
  html.dark .platform-hub-card p,
  html.dark .partner-category p,
  html.dark .package-card p,
  html.dark .story-card p,
  html.dark .info p,
  html.dark .info li,
  html.dark .process-box li {
    color: #a6c7ba !important;
  }
  html.dark .project-facts > div,
  html.dark .project-estimate-slot,
  html.dark .move-quantity,
  html.dark .move-time-card,
  html.dark .summary-head,
  html.dark .scope,
  html.dark .agreement-text,
  html.dark .tracking-result,
  html.dark .project-reveal,
  html.dark .jump a,
  html.dark .bank-transfer-panel,
  html.dark .checkout-transfer,
  html.dark .platform-detail-grid > div {
    background: #122d25 !important;
    border-color: rgba(68, 134, 110, 0.4) !important;
    color: #dff0e9 !important;
  }
  html.dark input,
  html.dark select,
  html.dark textarea {
    background: #081813 !important;
    border-color: rgba(74, 142, 118, 0.5) !important;
    color: #f0faf5 !important;
  }
  html.dark .calendar-grid button:not(.chosen) {
    background: #0b1f19 !important;
    border-color: rgba(74, 142, 118, 0.4) !important;
    color: #dff0e9 !important;
  }
  #nexus-theme-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    border-radius: 999px;
    border: 1px solid #cdd9dc;
    background: transparent;
    color: inherit;
    padding: 6px 11px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.18s ease;
    white-space: nowrap;
  }
  html.dark #nexus-theme-toggle {
    border-color: rgba(82, 158, 131, 0.5);
    background: #112a22;
    color: #e6f2ed;
  }
  #nexus-theme-toggle:hover {
    border-color: #f47614;
  }
  .nexus-gps-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: 10px;
    padding: 8px 14px;
    border-radius: 9px;
    background: #064b36;
    color: #ffffff !important;
    font-size: 13px;
    font-weight: 800;
    text-decoration: none;
    transition: background 0.15s ease;
  }
  .nexus-gps-btn:hover {
    background: #f47614;
  }
</style>

<script>
(function () {
  ${
    defaultLang
      ? `try {
    var hasUrlLang = new URLSearchParams(window.location.search).has('lang');
    if (!hasUrlLang && !localStorage.getItem('nexusLanguage')) {
      localStorage.setItem('nexusLanguage', '${defaultLang}');
    }
  } catch (e) {}`
      : ''
  }

  // 1. Day / Night Theme Initialization & Toggle Button
  function isCurrentZh() {
    return (document.documentElement.lang || '').toLowerCase().indexOf('zh') === 0;
  }

  function resolveInitialLight() {
    try {
      var stored = localStorage.getItem('nexus_theme');
      if (stored === 'light') return true;
      if (stored === 'dark') return false;
      var hr = new Date().getHours();
      return hr >= 7 && hr < 19;
    } catch (e) {
      return true;
    }
  }

  function applyTheme(isLight) {
    var root = document.documentElement;
    if (isLight) {
      root.classList.add('light');
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
      root.classList.remove('light');
    }
    var btn = document.getElementById('nexus-theme-toggle');
    if (btn) {
      var zh = isCurrentZh();
      btn.innerHTML = isLight
        ? '<span>☀️</span><span>' + (zh ? '日间' : 'Day') + '</span>'
        : '<span>🌙</span><span>' + (zh ? '夜间' : 'Night') + '</span>';
    }
  }

  applyTheme(resolveInitialLight());

  function injectHeaderControls() {
    if (!document.getElementById('nexus-theme-toggle')) {
      var langBox = document.querySelector('.header-actions, .payment-header, .account-header .wrap, .platform-page-header');
      if (langBox) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'nexus-theme-toggle';
        btn.title = '切换日间/夜间模式 / Toggle Day/Night Mode';
        btn.onclick = function () {
          var nextLight = document.documentElement.classList.contains('dark');
          try {
            localStorage.setItem('nexus_theme', nextLight ? 'light' : 'dark');
          } catch (e) {}
          applyTheme(nextLight);
        };
        var langPill = langBox.querySelector('.lang');
        if (langPill && langPill.parentNode === langBox) {
          langBox.insertBefore(btn, langPill);
        } else {
          langBox.appendChild(btn);
        }
        applyTheme(!document.documentElement.classList.contains('dark'));
      }
    }

    // Add discrete Smart Admin link in footer
    var footerInner = document.querySelector('.footer-inner');
    if (footerInner && !document.getElementById('nexus-admin-footer-link')) {
      var adminLink = document.createElement('a');
      adminLink.id = 'nexus-admin-footer-link';
      adminLink.href = '/admin/login';
      adminLink.style.cssText = 'color:#f4c360;text-decoration:none;font-weight:700;font-size:12px;opacity:0.85;';
      adminLink.textContent = isCurrentZh() ? '👑 智能管理后台' : '👑 Smart Admin';
      footerInner.appendChild(adminLink);
    }
  }

  // 2. Enhance #trackingResult with Live GPS Map Link (/track/[token])
  function enhanceTrackingResult() {
    var box = document.getElementById('trackingResult');
    if (!box || box.hidden) return;
    if (box.querySelector('.nexus-gps-btn')) return;
    var strongEl = box.querySelector('strong');
    if (!strongEl) return;
    var orderId = (strongEl.textContent || '').trim();
    if (!orderId) return;

    var tokenOrId = orderId;
    try {
      var saved = JSON.parse(localStorage.getItem('zhangLastBooking') || 'null');
      if (saved && saved.id === orderId && saved.token) {
        tokenOrId = saved.token;
      }
    } catch (e) {}

    var gpsBtn = document.createElement('a');
    gpsBtn.className = 'nexus-gps-btn';
    gpsBtn.href = '/track/' + encodeURIComponent(tokenOrId) + '/';
    gpsBtn.textContent = isCurrentZh() ? '📍 打开实时 GPS 追踪地图 →' : '📍 Open Live GPS Map →';
    box.appendChild(gpsBtn);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      injectHeaderControls();
      enhanceTrackingResult();
    });
  } else {
    injectHeaderControls();
    enhanceTrackingResult();
  }

  var observer = new MutationObserver(function () {
    injectHeaderControls();
    enhanceTrackingResult();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // 3. Subtle Canadian Maple Leaves & Blossom Scroll Animation
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    var canvas = document.createElement('canvas');
    canvas.id = 'canadian-leaves-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:30;transform:translate3d(0,0,0);';
    document.body.appendChild(canvas);

    var ctx = canvas.getContext('2d', { alpha: true });
    if (ctx) {
      var width = window.innerWidth;
      var height = window.innerHeight;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      function resizeCanvas() {
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      resizeCanvas();
      window.addEventListener('resize', resizeCanvas, { passive: true });

      var palettes = [
        ['#d98236', '#9c5417'],
        ['#f59e0b', '#b45309'],
        ['#22c55e', '#15803d']
      ];
      var particles = [];
      var maxParticles = 6;
      var animId = null;
      var lastScrollY = window.scrollY;
      var scrollVel = 0;

      function drawMapleLeaf(c, sz) {
        var s = sz / 32;
        c.beginPath();
        c.moveTo(0, -16 * s);
        c.lineTo(2.8 * s, -9.5 * s);
        c.lineTo(7.5 * s, -12.5 * s);
        c.lineTo(6.5 * s, -5.5 * s);
        c.lineTo(13.5 * s, -3.2 * s);
        c.lineTo(9 * s, 1.2 * s);
        c.lineTo(14.5 * s, 6.8 * s);
        c.lineTo(8 * s, 7 * s);
        c.lineTo(5 * s, 11.5 * s);
        c.lineTo(1.8 * s, 8 * s);
        c.lineTo(1.2 * s, 16 * s);
        c.lineTo(-1.2 * s, 16 * s);
        c.lineTo(-1.8 * s, 8 * s);
        c.lineTo(-5 * s, 11.5 * s);
        c.lineTo(-8 * s, 7 * s);
        c.lineTo(-14.5 * s, 6.8 * s);
        c.lineTo(-9 * s, 1.2 * s);
        c.lineTo(-13.5 * s, -3.2 * s);
        c.lineTo(-6.5 * s, -5.5 * s);
        c.lineTo(-7.5 * s, -12.5 * s);
        c.lineTo(-2.8 * s, -9.5 * s);
        c.closePath();
      }

      function spawnLeaf(dir) {
        if (particles.length >= maxParticles) return;
        var pal = palettes[Math.floor(Math.random() * palettes.length)];
        var isDown = dir >= 0;
        particles.push({
          x: Math.random() * width,
          y: isDown ? -20 : height + 20,
          vx: (Math.random() - 0.5) * 0.8,
          vy: (Math.random() * 0.9 + 0.6) * (isDown ? 1 : -0.6),
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.025,
          sway: Math.random() * Math.PI * 2,
          size: [11, 14, 17][Math.floor(Math.random() * 3)],
          color: pal[0],
          opacity: Math.random() * 0.14 + 0.12,
          life: 0,
          maxLife: Math.random() * 160 + 120
        });
      }

      function stepLeaves() {
        ctx.clearRect(0, 0, width, height);
        for (var i = particles.length - 1; i >= 0; i--) {
          var p = particles[i];
          p.life++;
          p.sway += 0.02;
          p.x += p.vx + Math.sin(p.sway) * 0.7;
          p.y += p.vy;
          p.rot += p.vRot;
          var alpha = p.opacity;
          if (p.life < 20) alpha = (p.life / 20) * p.opacity;
          else if (p.life > p.maxLife - 40) alpha = ((p.maxLife - p.life) / 40) * p.opacity;
          if (alpha > 0.01) {
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
            ctx.fillStyle = p.color;
            drawMapleLeaf(ctx, p.size);
            ctx.fill();
            ctx.restore();
          }
          if (p.life >= p.maxLife || p.y < -50 || p.y > height + 50) {
            particles.splice(i, 1);
          }
        }
        animId = particles.length > 0 ? requestAnimationFrame(stepLeaves) : null;
      }

      window.addEventListener('scroll', function () {
        var cur = window.scrollY;
        scrollVel = cur - lastScrollY;
        lastScrollY = cur;
        if (Math.abs(scrollVel) > 15 && Math.random() < 0.28) {
          spawnLeaf(scrollVel);
          if (!animId && particles.length > 0) {
            animId = requestAnimationFrame(stepLeaves);
          }
        }
      }, { passive: true });
    }
  }
})();
</script>
`;
}

/**
 * Fetches live HTML from the boss's ChatGPT site, rewrites origin URLs,
 * strips sandbox challenge scripts, and injects our Astro enhancements.
 */
export async function fetchBossPageHtml(
  upstreamPath: string,
  requestUrl: URL,
  defaultLang?: 'zh' | 'en',
  requestHeaders?: Headers | HeadersInit
): Promise<string | null> {
  try {
    const targetUrl = new URL(upstreamPath, BOSS_UPSTREAM_ORIGIN);
    requestUrl.searchParams.forEach((val, key) => {
      targetUrl.searchParams.set(key, val);
    });
    if (defaultLang && !targetUrl.searchParams.has('lang')) {
      targetUrl.searchParams.set('lang', defaultLang);
    }

    const headers: Record<string, string> = {
      Accept: 'text/html,application/xhtml+xml',
      'User-Agent': 'MasterZhang-Astro-LiveSync/1.0',
    };

    if (requestHeaders) {
      const incoming = requestHeaders instanceof Headers ? requestHeaders : new Headers(requestHeaders);
      const cookie = incoming.get('cookie');
      if (cookie) {
        const sanitizedCookie = cookie
          .split(';')
          .map((c) => c.trim())
          .filter((c) => c && !c.startsWith('mz_admin='))
          .join('; ');
        if (sanitizedCookie) headers['Cookie'] = sanitizedCookie;
      }
      const auth = incoming.get('authorization');
      if (auth) headers['Authorization'] = auth;
    }

    const res = await fetch(targetUrl.toString(), {
      headers,
    });

    if (!res.ok) {
      return null;
    }

    let html = await res.text();

    // 1. Remove Cloudflare challenge iframe script from .chatgpt.site
    html = html.replace(/<script>\(function\(\)\{function c\(\)\{var b=a\.contentDocument[\s\S]*?<\/script>/g, '');

    // 2. Replace hardcoded boss sandbox URLs with the active site origin
    html = html.replaceAll(BOSS_UPSTREAM_ORIGIN, requestUrl.origin);

    // 3. Inject our Astro enhancement snippet before </body>
    const snippet = buildAstroEnhancementSnippet(requestUrl.origin, defaultLang);
    if (html.includes('</body>')) {
      html = html.replace('</body>', `${snippet}</body>`);
    } else {
      html += snippet;
    }

    return html;
  } catch {
    return null;
  }
}

/**
 * Proxies static assets (/_next/*, /site.js, /cleaning.js, images, fonts)
 * or RSC payloads and dynamic APIs from the boss's ChatGPT site.
 */
export async function proxyBossAssetOrRequest(request: Request, url: URL): Promise<Response | null> {
  try {
    const upstreamUrl = new URL(url.pathname + url.search, BOSS_UPSTREAM_ORIGIN);
    const headers = new Headers();
    const accept = request.headers.get('accept');
    if (accept) headers.set('Accept', accept);
    const rsc = request.headers.get('rsc');
    if (rsc) headers.set('RSC', rsc);
    const nextRouterState = request.headers.get('next-router-state-tree');
    if (nextRouterState) headers.set('Next-Router-State-Tree', nextRouterState);
    const contentType = request.headers.get('content-type');
    if (contentType) headers.set('Content-Type', contentType);
    const auth = request.headers.get('authorization');
    if (auth) headers.set('Authorization', auth);
    const cookie = request.headers.get('cookie');
    if (cookie) {
      const sanitizedCookie = cookie
        .split(';')
        .map((c) => c.trim())
        .filter((c) => c && !c.startsWith('mz_admin='))
        .join('; ');
      if (sanitizedCookie) headers.set('Cookie', sanitizedCookie);
    }

    // Ensure upstream CSRF check succeeds for form / API POST requests
    headers.set('Origin', BOSS_UPSTREAM_ORIGIN);
    headers.set('Referer', `${BOSS_UPSTREAM_ORIGIN}${url.pathname}`);
    headers.set('User-Agent', request.headers.get('user-agent') || 'MasterZhang-Astro-LiveSync/1.0');

    const res = await fetch(upstreamUrl.toString(), {
      method: request.method,
      headers,
      body: request.method !== 'GET' && request.method !== 'HEAD' ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });

    const respHeaders = new Headers();
    const upstreamType = res.headers.get('content-type');
    if (upstreamType) respHeaders.set('Content-Type', upstreamType);

    const location = res.headers.get('location');
    if (location) {
      respHeaders.set('Location', location.replaceAll(BOSS_UPSTREAM_ORIGIN, url.origin));
    }

    // Forward Set-Cookie headers, stripping upstream domain so cookie sets for nexusmoving.ca
    const setCookieHeaders = typeof (res.headers as any).getSetCookie === 'function'
      ? (res.headers as any).getSetCookie()
      : res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : [];

    for (const sc of setCookieHeaders) {
      if (sc) {
        const cleanSc = sc.replace(/Domain=[^;]+;?\s*/gi, '');
        respHeaders.append('Set-Cookie', cleanSc);
      }
    }

    if (url.pathname.startsWith('/_next/static/')) {
      respHeaders.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (url.pathname.endsWith('.js') || url.pathname.endsWith('.css')) {
      respHeaders.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=60');
    } else if (/\.(png|jpg|jpeg|webp|svg|gif|ico|woff|woff2)$/i.test(url.pathname)) {
      respHeaders.set('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    } else {
      respHeaders.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    }

    // Rewrite hardcoded .chatgpt.site URLs inside JS/text responses
    if (
      upstreamType &&
      (upstreamType.includes('javascript') ||
        upstreamType.includes('text/') ||
        upstreamType.includes('application/json') ||
        upstreamType.includes('text/x-component'))
    ) {
      let text = await res.text();
      text = text.replaceAll(BOSS_UPSTREAM_ORIGIN, url.origin);
      if (url.pathname.startsWith('/')) {
        text = text.replace(/<script>\(function\(\)\{function c\(\)\{var b=a\.contentDocument[\s\S]*?<\/script>/g, '');
      }
      return new Response(text, {
        status: res.status,
        headers: respHeaders,
      });
    }

    return new Response(res.body, {
      status: res.status,
      headers: respHeaders,
    });
  } catch {
    return null;
  }
}
