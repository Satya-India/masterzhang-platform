export const prerender = false;

import type { APIRoute } from 'astro';
import { getJobByTrackToken, updateJobAdmin } from '@/lib/jobs';
import { notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';
import { BOSS_UPSTREAM_ORIGIN } from '@/lib/boss-sync';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const env = getEnv(locals);
    const kv = env?.JOBS;

    const id = (url.searchParams.get('id') || '').trim().toUpperCase();
    const token = (url.searchParams.get('token') || '').trim();
    const lookupKey = token || id;

    // 1. Check upstream boss site first
    const upRes = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/payments${url.search}`, {
      headers: { Accept: 'application/json' },
    }).catch(() => null);

    if (upRes && upRes.ok) {
      const data = await upRes.json();
      return new Response(JSON.stringify(data), { status: 200, headers: HEADERS });
    }

    // 2. Fallback to our Cloudflare KV if the order was created in /admin/dispatch
    if (kv && lookupKey) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (job) {
        const parts = (job.serviceAddress || '').split('➔').map((s) => s.trim());
        const servicesList =
          job.services && job.services.length > 0
            ? job.services
            : (job.serviceType || 'move').split(',').map((s) => s.trim());
        const est = typeof job.estimate === 'number' ? job.estimate : 260;

        return new Response(
          JSON.stringify({
            order: {
              id: job.jobId,
              token: job.trackToken,
              status: job.termsAccepted ? 'agreement_signed' : 'requested',
              customer_name: job.customerName,
              phone: job.customerPhone,
              email: job.customerEmail,
              preferred_at: job.scheduledAt || '',
              origin: parts[0] || job.serviceAddress || '',
              destination: parts[1] || '',
              notes: job.notes || '',
              estimate_cad: est,
              services_json: JSON.stringify(servicesList),
              requested_team_id: job.assignedTeamId || null,
            },
            invoice: null,
            settings: {
              enabled: 1,
              receiving_name: 'nexusmoving',
              receiving_email: 'nexusmoving@gmail.com',
            },
            receipts: [],
          }),
          { status: 200, headers: HEADERS }
        );
      }
    }

    if (upRes) {
      const errBody = await upRes.text();
      return new Response(errBody, { status: upRes.status, headers: HEADERS });
    }

    return new Response(JSON.stringify({ error: 'Order not found / 未找到该订单' }), {
      status: 404,
      headers: HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const POST: APIRoute = async ({ request, url, locals }) => {
  try {
    const env = getEnv(locals);
    const kv = env?.JOBS;
    const formData = await request.formData();

    const id = String(formData.get('id') || '').trim().toUpperCase();
    const token = String(formData.get('token') || '').trim();
    const payerName = String(formData.get('payerName') || '').trim();
    const amount = String(formData.get('amount') || '').trim();
    const reference = String(formData.get('reference') || '').trim();
    const transferredAt = String(formData.get('transferredAt') || '').trim();

    // 1. Forward to upstream boss payment API
    let upOk = false;
    let upData: any = { ok: true };
    try {
      const upRes = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/payments`, {
        method: 'POST',
        body: formData as unknown as BodyInit,
      });
      upData = await upRes.json().catch(() => ({ ok: upRes.ok }));
      upOk = upRes.ok;
    } catch {
      upOk = true;
    }

    // 2. Sync payment receipt notification into our KV + Telegram Bot
    const lookupKey = token || id;
    if (kv && lookupKey) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (job) {
        const paymentNote = `[Interac预付款: $${amount} CAD | 付款人: ${payerName} | 参考号: ${reference || '已传截图'} | 日期: ${transferredAt || '今日'}]`;
        const updated = await updateJobAdmin(kv, job, {
          adminNotes: [job.adminNotes, paymentNote].filter(Boolean).join(' · '),
        });
        await notifyTelegramForJob(
          kv,
          env,
          updated,
          'status_change',
          `💰 收到客户 Interac 预付款凭证 ($${amount} CAD)`,
          url.origin
        ).catch(() => {});
      }
    }

    return new Response(JSON.stringify(upData), {
      status: upOk ? 200 : 400,
      headers: HEADERS,
    });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const PATCH: APIRoute = async ({ request, locals }) => {
  try {
    const rawText = await request.text();
    const raw = JSON.parse(rawText || '{}');
    const env = getEnv(locals);
    const kv = env?.JOBS;

    // 1. Forward to upstream
    const upRes = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/payments`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: rawText,
    }).catch(() => null);

    // 2. Also update in our Cloudflare KV if present
    const lookupKey = String(raw.token || raw.id || '').trim();
    if (kv && lookupKey) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (job) {
        const origin = String(raw.origin || '').trim();
        const destination = String(raw.destination || '').trim();
        const serviceAddress = origin
          ? destination
            ? `${origin} ➔ ${destination}`
            : origin
          : job.serviceAddress;
        await updateJobAdmin(kv, job, {
          customerName: raw.name ? String(raw.name).trim() : job.customerName,
          customerPhone: raw.contactPhone ? String(raw.contactPhone).trim() : job.customerPhone,
          scheduledAt: raw.preferredAt !== undefined ? String(raw.preferredAt).trim() : job.scheduledAt,
          serviceAddress,
          notes: raw.notes !== undefined ? String(raw.notes).trim() : job.notes,
        });
      }
    }

    if (upRes) {
      const body = await upRes.text();
      return new Response(body, { status: upRes.status, headers: HEADERS });
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
