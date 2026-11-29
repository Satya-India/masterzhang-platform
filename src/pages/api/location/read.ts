/**
 * GET /api/location/read?t={trackToken}
 * --------------------------------------
 * Polled by the customer tracking page every 10 seconds.
 * Returns only the public-safe fields (no driverToken exposed).
 */

export const prerender = false;

import type { APIContext } from 'astro';
import { getJobByTrackToken, getTrackingStageIndex, STATUS_LABELS } from '@/lib/jobs';
import { getEnv } from '@/lib/cf-env';

const ALLOWED_ORIGINS = new Set(['https://nexusmoving.ca', 'https://www.nexusmoving.ca']);

function buildHeaders(request: Request) {
  const origin = request.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };
  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export async function GET({ request, url, locals }: APIContext) {
  const HEADERS = buildHeaders(request);
  const env = getEnv(locals);
  const kv = env?.JOBS;
  if (!kv) return new Response('Service unavailable', { status: 503, headers: HEADERS });

  const trackToken = (url.searchParams.get('t') || url.searchParams.get('id') || '').trim();
  if (!trackToken || trackToken.length < 3) {
    return new Response(JSON.stringify({ error: 'Missing or invalid token' }), { status: 400, headers: HEADERS });
  }

  const job = await getJobByTrackToken(kv, trackToken);
  if (!job) {
    return new Response(JSON.stringify({ error: 'Tracking link not found or expired' }), { status: 404, headers: HEADERS });
  }

  const label = STATUS_LABELS[job.status] ?? STATUS_LABELS.pending;
  const stageIndex = getTrackingStageIndex(job);

  const payload = {
    jobId: job.jobId,
    trackToken: job.trackToken,
    status: job.status,
    stageIndex,
    termsAccepted: Boolean(job.termsAccepted),
    statusEn: label.en,
    statusZh: label.zh,
    statusColor: label.color,
    driverName: job.driverName || null,
    vehicleLabel: job.vehicleLabel || null,
    serviceType: job.serviceType,
    serviceAddress: job.serviceAddress,
    lat: job.lat,
    lng: job.lng,
    lastUpdated: job.lastUpdated,
    scheduledAt: job.scheduledAt,
  };

  return new Response(JSON.stringify(payload), { status: 200, headers: HEADERS });
}
