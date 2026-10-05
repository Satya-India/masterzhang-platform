import { env as workerEnv } from 'cloudflare:workers';

/**
 * Returns the Cloudflare Workers environment bindings (KV, vars, secrets).
 * Compatible with Astro 7 / @astrojs/cloudflare v14+ and fallbacks.
 */
export function getEnv(locals?: any): Record<string, any> {
  if (workerEnv && Object.keys(workerEnv).length > 0) {
    return workerEnv;
  }
  return (locals as any)?.runtime?.env ?? workerEnv ?? {};
}
