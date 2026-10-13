/**
 * src/pages/api/partnerships.ts
 * -----------------------------
 * Dual-Sync Partnerships API (Boss's ChatGPT Sandbox + Cloudflare KV + Telegram Bot)
 */

import type { APIRoute } from 'astro';
import { createJob } from '@/lib/jobs';
import { notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';
import { BOSS_UPSTREAM_ORIGIN } from '@/lib/boss-sync';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals, url }) => {
  try {
    const body = (await request.json()) as Record<string, any>;

    // 1. Forward to Boss's upstream /api/partnerships
    let upstreamData: Record<string, any> | null = null;
    try {
      const upstreamRes = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/partnerships`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (upstreamRes.ok) {
        upstreamData = (await upstreamRes.json()) as Record<string, any>;
      }
    } catch {
      // Upstream fallback
    }

    // 2. Also record in Cloudflare KV + send Telegram notification
    const env = getEnv(locals);
    const kv = env?.JOBS;
    if (kv) {
      const shortId = String(upstreamData?.id || `PT-${Math.floor(1000 + Math.random() * 9000)}`);
      const job = await createJob(kv, {
        jobId: shortId,
        customerName: `${body.companyName || 'Partner'} (${body.contactName || 'Contact'})`,
        customerEmail: String(body.email || ''),
        customerPhone: String(body.phone || ''),
        serviceType: `PARTNER: ${body.categoryLabel || body.category || 'Partnership'}`,
        serviceAddress: String(body.city || 'GTA'),
        scheduledAt: new Date().toISOString().slice(0, 10),
        notes: [
          `[PARTNER APPLICATION]`,
          `Category: ${body.categoryLabel || body.category || '-'}`,
          `Company: ${body.companyName || '-'}`,
          `Contact: ${body.contactName || '-'}`,
          body.licenseNo ? `License/Ins: ${body.licenseNo}` : '',
          body.summary ? `Summary: ${body.summary}` : '',
        ]
          .filter(Boolean)
          .join(' | '),
      });

      await notifyTelegramForJob(kv, env, job, 'partner', undefined, url.origin).catch(() => {});
    }

    return new Response(JSON.stringify(upstreamData || { ok: true }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Failed to submit partnership' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
