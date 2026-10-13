export const prerender = false;

import type { APIRoute } from 'astro';
import {
  createJob,
  getJobByTrackToken,
  acceptJobTerms,
  getTrackingStageIndex,
  STATUS_LABELS,
} from '@/lib/jobs';
import { notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

function serializeOrder(job: Awaited<ReturnType<typeof getJobByTrackToken>>) {
  if (!job) return null;
  const stageIndex = getTrackingStageIndex(job);
  const label = STATUS_LABELS[job.status] ?? STATUS_LABELS.pending;
  return {
    id: job.jobId,
    jobId: job.jobId,
    token: job.trackToken,
    trackToken: job.trackToken,
    status: job.status,
    stageIndex,
    statusEn: label.en,
    statusZh: label.zh,
    termsAccepted: Boolean(job.termsAccepted),
    signedAt: job.signedAt || null,
    preferredAt: job.scheduledAt || '',
    updatedAt: job.lastUpdated,
    driverName: job.driverName || null,
    vehicleLabel: job.vehicleLabel || null,
    assignedTeamId: job.assignedTeamId || '',
    serviceType: job.serviceType,
    serviceAddress: job.serviceAddress,
    services: job.services || (job.serviceType ? job.serviceType.split(',') : ['move']),
    estimate: job.estimate ?? null,
    lat: job.lat,
    lng: job.lng,
    trackUrl: `/track/${job.trackToken}/`,
  };
}

export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const env = getEnv(locals);
    const kv = env?.JOBS;

    const token = (url.searchParams.get('token') || url.searchParams.get('t') || '').trim();
    const id = (url.searchParams.get('id') || '').trim();
    const lookupKey = token || id;

    if (!lookupKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing booking number or token' }),
        { status: 400, headers: HEADERS }
      );
    }

    if (kv) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (!job) {
        return new Response(
          JSON.stringify({ ok: false, error: 'Booking not found' }),
          { status: 404, headers: HEADERS }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, order: serializeOrder(job) }),
        { status: 200, headers: HEADERS }
      );
    }

    // Fallback for local dev without KV
    return new Response(
      JSON.stringify({
        ok: true,
        order: {
          id: id || 'NZ-1001',
          jobId: id || 'NZ-1001',
          token: token || lookupKey,
          trackToken: token || lookupKey,
          status: 'pending',
          stageIndex: 0,
          statusEn: 'Requested',
          statusZh: '已提交',
          termsAccepted: false,
          signedAt: null,
          preferredAt: '',
          updatedAt: new Date().toISOString(),
          driverName: 'NEXUS Central Dispatch',
          vehicleLabel: 'Fleet Coordination',
          serviceType: 'move',
          serviceAddress: 'Toronto GTA',
          services: ['move'],
          estimate: null,
          lat: null,
          lng: null,
          trackUrl: `/track/${encodeURIComponent(token || id || 'NZ-1001')}/`,
        },
      }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Server error' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const POST: APIRoute = async ({ request, url, locals }) => {
  try {
    const raw = await request.json();
    const env = getEnv(locals);
    const kv = env?.JOBS;

    const customerName = String(raw.name || raw.customerName || 'Anonymous Client').trim();
    const customerEmail = String(raw.email || raw.customerEmail || 'no-email@provided.local').trim();
    const customerPhone = String(raw.phone || raw.customerPhone || '416-000-0000').trim();
    const isPartner = raw.type === 'partner_inquiry';
    const servicesArr: string[] = Array.isArray(raw.services)
      ? raw.services.map(String)
      : raw.service
        ? [String(raw.service)]
        : isPartner
          ? ['partner']
          : ['move'];
    const serviceType = String(raw.service || raw.serviceType || servicesArr.join(',') || 'move').trim();
    const origin = String(raw.address || raw.origin || raw.postalCode || 'Toronto GTA').trim();
    const destination = String(raw.destination || '').trim();
    const serviceAddress = destination ? `${origin} ➔ ${destination}` : origin;
    const scheduledAt = String(raw.preferredAt || raw.preferred || raw.targetDate || '').trim();
    const notes = String(raw.notes || raw.message || '').trim();
    const estimate = typeof raw.estimate === 'number' ? raw.estimate : undefined;

    // Determine driver / team assignment preference
    const reqTeam = String(raw.requestedTeamId || raw.team || raw.preferredTeam || '').trim();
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

    const shortId = `NZ-${Math.floor(1000 + Math.random() * 9000)}`;

    if (kv) {
      const job = await createJob(kv, {
        jobId: shortId,
        customerName,
        customerEmail,
        customerPhone,
        serviceType,
        serviceAddress,
        scheduledAt,
        notes: `[意向车队: ${driverName}] [区域: ${raw.serviceArea || 'GTA'}] ${notes}`.trim(),
        driverName,
        vehicleLabel,
        assignedTeamId,
        services: servicesArr,
        estimate,
        termsAccepted: false,
      });

      // Send real-time Telegram notification if configured
      await notifyTelegramForJob(
        kv,
        env,
        job,
        isPartner ? 'partner' : 'new_booking',
        undefined,
        url.origin
      ).catch(() => {});

      return new Response(
        JSON.stringify({
          ok: true,
          id: shortId,
          jobId: shortId,
          token: job.trackToken,
          trackToken: job.trackToken,
          trackUrl: `/track/${job.trackToken}/`,
          driverUrl: `/driver/${job.driverToken}/`,
          order: serializeOrder(job),
        }),
        { status: 200, headers: HEADERS }
      );
    }

    // In local dev without KV binding fallback
    const mockToken = crypto.randomUUID();
    return new Response(
      JSON.stringify({
        ok: true,
        id: shortId,
        jobId: shortId,
        token: mockToken,
        trackToken: mockToken,
        trackUrl: `/track/${mockToken}/`,
        driverUrl: `/driver/${mockToken}/`,
      }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Server error' }),
      { status: 500, headers: HEADERS }
    );
  }
};

export const PATCH: APIRoute = async ({ request, url, locals }) => {
  try {
    const raw = await request.json();
    const env = getEnv(locals);
    const kv = env?.JOBS;

    const lookupKey = String(raw.token || raw.trackToken || raw.id || raw.jobId || '').trim();
    if (!lookupKey) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Missing booking token or ID' }),
        { status: 400, headers: HEADERS }
      );
    }

    if (kv) {
      const job = await getJobByTrackToken(kv, lookupKey);
      if (!job) {
        return new Response(
          JSON.stringify({ ok: false, error: 'Booking not found' }),
          { status: 404, headers: HEADERS }
        );
      }

      if (raw.action === 'agree' || raw.accepted) {
        const updated = await acceptJobTerms(kv, job);
        await notifyTelegramForJob(
          kv,
          env,
          updated,
          'terms_agreed',
          undefined,
          url.origin
        ).catch(() => {});
        return new Response(
          JSON.stringify({ ok: true, order: serializeOrder(updated) }),
          { status: 200, headers: HEADERS }
        );
      }

      return new Response(
        JSON.stringify({ ok: true, order: serializeOrder(job) }),
        { status: 200, headers: HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ ok: true }),
      { status: 200, headers: HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Server error' }),
      { status: 500, headers: HEADERS }
    );
  }
};
