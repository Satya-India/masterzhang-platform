export const prerender = false;

import type { APIRoute } from 'astro';
import {
  createJob,
  getJobByTrackToken,
  acceptJobTerms,
  getTrackingStageIndex,
  type JobRecord,
} from '@/lib/jobs';
import { notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';
import { BOSS_UPSTREAM_ORIGIN } from '@/lib/boss-sync';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

function generateHex48Token(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function mapStageIndexToBossStatus(stageIndex: number, upstreamStatus?: string): string {
  // If admin/dispatcher advanced the order to Confirmed (2) or beyond in /admin/dispatch or Telegram,
  // our dispatch stage takes precedence so live tracking reflects dispatch updates!
  if (stageIndex >= 6) return 'completed';
  if (stageIndex === 5) return 'in_progress';
  if (stageIndex === 4) return 'crew_dispatched';
  if (stageIndex === 3) return 'scheduled';
  if (stageIndex === 2) return 'confirmed';

  // For stages 0..1, preserve upstream payment review statuses if present
  if (upstreamStatus === 'awaiting_payment' || upstreamStatus === 'payment_review' || upstreamStatus === 'cancelled') {
    return upstreamStatus;
  }
  return stageIndex >= 1 ? 'agreement_signed' : 'requested';
}

function jobRecordToBossOrder(job: JobRecord, upstreamOrder?: Record<string, any> | null) {
  const stageIdx = getTrackingStageIndex(job);
  const status = mapStageIndexToBossStatus(stageIdx, upstreamOrder?.status);
  const parts = (job.serviceAddress || '').split('➔').map((s) => s.trim());
  const origin = upstreamOrder?.origin || parts[0] || job.serviceAddress || 'Toronto GTA';
  const destination = upstreamOrder?.destination || parts[1] || '';
  const servicesList = job.services && job.services.length > 0
    ? job.services
    : (job.serviceType || 'move').split(',').map((s) => s.trim()).filter(Boolean);

  return {
    ...(upstreamOrder || {}),
    id: job.jobId || upstreamOrder?.id,
    token: job.trackToken || upstreamOrder?.token,
    status,
    updated_at: job.lastUpdated || upstreamOrder?.updated_at || new Date().toISOString(),
    preferred_at: job.scheduledAt || upstreamOrder?.preferred_at || '',
    signed_at: job.termsAccepted ? (job.signedAt || job.createdAt) : (upstreamOrder?.signed_at || null),
    estimate_cad: typeof job.estimate === 'number' ? job.estimate : (upstreamOrder?.estimate_cad ?? 0),
    services_json: upstreamOrder?.services_json || JSON.stringify(servicesList),
    customer_name: job.customerName || upstreamOrder?.customer_name || '',
    phone: job.customerPhone || upstreamOrder?.phone || '',
    email: job.customerEmail || upstreamOrder?.email || '',
    origin,
    destination,
    notes: job.notes || upstreamOrder?.notes || '',
    requested_team_id: job.assignedTeamId || upstreamOrder?.requested_team_id || null,
    trackUrl: `/track/${job.trackToken}/`,
  };
}

export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const env = getEnv(locals);
    const kv = env?.JOBS;

    const token = (url.searchParams.get('token') || '').trim();
    const id = (url.searchParams.get('id') || '').trim().toUpperCase();
    const phone = (url.searchParams.get('phone') || '').trim();
    const lookupKey = token || id;

    if (!lookupKey) {
      return new Response(JSON.stringify({ error: 'Missing order number or token' }), {
        status: 400,
        headers: HEADERS,
      });
    }

    // 1. Query upstream boss site in parallel with our Cloudflare KV
    const upstreamPromise = fetch(`${BOSS_UPSTREAM_ORIGIN}/api/orders${url.search}`, {
      headers: { Accept: 'application/json' },
    })
      .then(async (r) => (r.ok ? await r.json() : null))
      .catch(() => null);

    const kvJobPromise = kv ? getJobByTrackToken(kv, lookupKey) : Promise.resolve(null);

    const [upstreamData, kvJob] = await Promise.all([upstreamPromise, kvJobPromise]);
    const upstreamOrder = upstreamData?.order || null;

    if (kvJob) {
      return new Response(
        JSON.stringify({
          ok: true,
          order: jobRecordToBossOrder(kvJob, upstreamOrder),
        }),
        { status: 200, headers: HEADERS }
      );
    }

    if (upstreamOrder) {
      // Backfill into our KV if not yet stored so it appears in /admin/dispatch
      if (kv && upstreamOrder.id) {
        let servicesArr: string[] = ['move'];
        try {
          servicesArr = JSON.parse(upstreamOrder.services_json || '["move"]');
        } catch {}
        const created = await createJob(kv, {
          trackToken: token || upstreamOrder.token || generateHex48Token(),
          jobId: String(upstreamOrder.id).toUpperCase(),
          customerName: String(upstreamOrder.customer_name || 'Client'),
          customerEmail: String(upstreamOrder.email || 'no-email@provided.local'),
          customerPhone: String(upstreamOrder.phone || phone || ''),
          serviceType: servicesArr.join(','),
          serviceAddress: upstreamOrder.destination
            ? `${upstreamOrder.origin || 'GTA'} ➔ ${upstreamOrder.destination}`
            : String(upstreamOrder.origin || 'Toronto GTA'),
          scheduledAt: String(upstreamOrder.preferred_at || ''),
          notes: String(upstreamOrder.notes || ''),
          driverName: 'NEXUS 中央调度待分配',
          vehicleLabel: '待指派车队',
          services: servicesArr,
          estimate: typeof upstreamOrder.estimate_cad === 'number' ? upstreamOrder.estimate_cad : undefined,
          termsAccepted: Boolean(upstreamOrder.signed_at),
          signedAt: upstreamOrder.signed_at || undefined,
        }).catch(() => null);

        if (created) {
          return new Response(
            JSON.stringify({
              ok: true,
              order: jobRecordToBossOrder(created, upstreamOrder),
            }),
            { status: 200, headers: HEADERS }
          );
        }
      }

      return new Response(JSON.stringify({ ok: true, order: upstreamOrder }), {
        status: 200,
        headers: HEADERS,
      });
    }

    return new Response(JSON.stringify({ error: 'Order not found' }), {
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
    const rawBody = await request.text();
    const raw = JSON.parse(rawBody || '{}');
    const env = getEnv(locals);
    const kv = env?.JOBS;

    // 1. Forward to boss's upstream ChatGPT backend so /payment and /account stay synced
    let upstreamBody: any = null;
    try {
      const upRes = await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawBody,
      });
      if (upRes.ok) {
        upstreamBody = await upRes.json();
      }
    } catch {
      // Upstream unreachable — fall back to local generation
    }

    const orderId = String(
      upstreamBody?.id || `ZM-${Math.floor(1000000000 + Math.random() * 9000000000)}`
    ).toUpperCase();
    const trackToken = String(upstreamBody?.token || generateHex48Token());

    const customerName = String(raw.name || raw.customerName || 'Anonymous Client').trim();
    const customerEmail = String(raw.email || raw.customerEmail || 'no-email@provided.local').trim();
    const customerPhone = String(raw.phone || raw.customerPhone || '416-000-0000').trim();
    const servicesArr: string[] = Array.isArray(raw.services)
      ? raw.services.map(String)
      : raw.service
        ? [String(raw.service)]
        : ['move'];
    const serviceType = servicesArr.join(',') || 'move';
    const origin = String(raw.origin || raw.address || 'Toronto GTA').trim();
    const destination = String(raw.destination || '').trim();
    const serviceAddress = destination ? `${origin} ➔ ${destination}` : origin;
    const scheduledAt = String(raw.preferredAt || raw.preferred || '').trim();
    const notes = String(raw.notes || '').trim();
    const estimate = typeof raw.estimate === 'number' ? raw.estimate : undefined;
    const termsAccepted = Boolean(raw.termsAccepted ?? true);

    const reqTeam = String(raw.requestedTeamId || raw.details?.requestedTeamId || '').trim();
    let driverName = 'NEXUS 中央调度待分配';
    let vehicleLabel = '待指派车队';
    let assignedTeamId = '';
    if (reqTeam === '001') {
      driverName = '张师傅团队 · 001 (Master Zhang)';
      vehicleLabel = '厢式货车 — GTA 西区 (Box Truck)';
      assignedTeamId = '001';
    } else if (reqTeam === '002') {
      driverName = '李师傅团队 · 002 (Master Li)';
      vehicleLabel = '皮卡加拖车 — GTA 东区 (Pickup & Trailer)';
      assignedTeamId = '002';
    } else if (reqTeam === '003') {
      driverName = '王师傅团队 · 003 (Master Wang)';
      vehicleLabel = '货运面包车 — GTA 中区 (Cargo Van)';
      assignedTeamId = '003';
    }

    if (kv) {
      const job = await createJob(kv, {
        trackToken,
        jobId: orderId,
        customerName,
        customerEmail,
        customerPhone,
        serviceType,
        serviceAddress,
        scheduledAt,
        notes: `[区域: ${raw.serviceArea || raw.details?.serviceArea || 'GTA'}] ${notes}`.trim(),
        driverName,
        vehicleLabel,
        assignedTeamId,
        services: servicesArr,
        estimate,
        termsAccepted,
        signedAt: termsAccepted ? new Date().toISOString() : undefined,
      });

      // Notify Telegram Bot in real time
      await notifyTelegramForJob(kv, env, job, 'new_booking', undefined, url.origin).catch(() => {});
    }

    return new Response(
      JSON.stringify({
        ok: true,
        ...(upstreamBody || {}),
        id: orderId,
        jobId: orderId,
        token: trackToken,
        trackToken,
        trackUrl: `/track/${trackToken}/`,
      }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: HEADERS,
    });
  }
};

export const PATCH: APIRoute = async ({ request, url, locals }) => {
  try {
    const rawBody = await request.text();
    const raw = JSON.parse(rawBody || '{}');
    const env = getEnv(locals);
    const kv = env?.JOBS;

    // Forward to boss's upstream API
    await fetch(`${BOSS_UPSTREAM_ORIGIN}/api/orders`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody,
    }).catch(() => {});

    const lookupKey = String(raw.token || raw.id || '').trim();
    if (kv && lookupKey) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (job && (raw.action === 'agree' || raw.accepted)) {
        const updated = await acceptJobTerms(kv, job);
        await notifyTelegramForJob(kv, env, updated, 'terms_agreed', undefined, url.origin).catch(() => {});
      }
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: HEADERS });
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err?.message || 'Server error' }), {
      status: 500,
      headers: HEADERS,
    });
  }
};
