export const prerender = false;

import type { APIRoute } from 'astro';
import { createJob } from '@/lib/jobs';
import { getEnv } from '@/lib/cf-env';

export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const raw = await request.json();
    const env = getEnv(locals);
    const kv = env.JOBS;

    const customerName = String(raw.name || raw.customerName || 'Anonymous Client').trim();
    const customerEmail = String(raw.email || raw.customerEmail || 'no-email@provided.local').trim();
    const customerPhone = String(raw.phone || raw.customerPhone || '416-000-0000').trim();
    const serviceType = String(raw.service || raw.serviceType || 'nexus_bundle').trim();
    const serviceAddress = String(raw.address || raw.origin || raw.postalCode || 'Toronto GTA').trim();
    const scheduledAt = String(raw.preferredAt || raw.preferred || raw.targetDate || '').trim();
    const notes = String(raw.notes || raw.message || '').trim();

    // Determine driver / team assignment preference
    let driverName = 'NEXUS Central Dispatch';
    let vehicleLabel = 'Fleet Coordination';
    if (raw.team === '001' || raw.preferredTeam === '001') {
      driverName = 'Master Zhang (张师傅团队 001)';
      vehicleLabel = 'Box Truck · West GTA';
    } else if (raw.team === '002' || raw.preferredTeam === '002') {
      driverName = 'Master Li (李师傅团队 002)';
      vehicleLabel = 'Pickup & Trailer · East GTA';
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
        notes: `[Team Preference: ${driverName}] [Details: ${JSON.stringify(raw.details || {})}] ${notes}`,
        driverName,
        vehicleLabel,
      });

      return new Response(
        JSON.stringify({
          ok: true,
          jobId: shortId,
          trackToken: job.trackToken,
          trackUrl: `/track/${job.trackToken}/`,
          driverUrl: `/driver/${job.driverToken}/`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // In local dev without KV binding fallback
    const mockToken = crypto.randomUUID();
    return new Response(
      JSON.stringify({
        ok: true,
        jobId: shortId,
        trackToken: mockToken,
        trackUrl: `/track/${mockToken}/`,
        driverUrl: `/driver/${mockToken}/`,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ ok: false, error: err?.message || 'Server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
