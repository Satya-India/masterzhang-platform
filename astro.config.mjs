// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

// https://astro.build/config
export default defineConfig({
  /**
   * Production origin — drives canonical URLs, OpenGraph, sitemap and JSON-LD.
   * Change this to your custom domain when it is provisioned.
   */
  site: 'https://nexusmoving.ca',

  /**
   * Static-first (SSG) architecture: every page is prerendered at build time
   * for zero-TTFB delivery on Cloudflare's edge. Only routes that explicitly
   * opt out with `export const prerender = false` (e.g. /api/quote) run as
   * serverless functions.
   */
  output: 'static',

  adapter: cloudflare({
    // "compile" runs sharp at build time for prerendered pages (best LCP),
    // and passes through on-demand routes on the edge.
    imageService: 'compile',
  }),

  integrations: [
    sitemap({
      filter: (page) => !page.includes('/admin') && !page.includes('/driver') && !page.includes('/track'),
      i18n: {
        defaultLocale: 'en',
        locales: { en: 'en-CA', zh: 'zh-CN' },
      },
      changefreq: 'weekly',
      priority: 0.8,
    }),
  ],

  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'zh'],
    routing: {
      prefixDefaultLocale: false, // English at "/", Chinese at "/zh/"
      redirectToDefaultLocale: false,
    },
  },

  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },

  vite: {
    plugins: [/** @type {any} */ (tailwindcss())],
    build: {
      cssMinify: 'lightningcss',
      minify: true,
    },
  },
});
