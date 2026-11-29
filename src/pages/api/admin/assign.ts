/**
 * POST /api/admin/assign
 * ----------------------
 * Assigns a driver/team to a job and sends a Telegram notification.
 */

export const prerender = false;

import type { APIContext } from 'astro';
import { getJobByTrackToken, assignDriver } from '@/lib/jobs';
import { getAdminSession, notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

export async function POST({ cookies, request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || (session.role !== 'admin' && session.role !== 'dispatcher')) {
    return new Response(session ? 'Forbidden' : 'Unauthorized', { status: session ? 403 : 401 });
  }

  const kv = env?.JOBS;
  if (!kv) return new Response('Service unavailable', { status: 503 });

  let body: { trackToken?: string; driverName?: string; vehicleLabel?: string; assignedTeamId?: string };
  try {
    body = await request.json();
  } catch {
    return new Response('Bad JSON', { status: 400 });
  }

  const { trackToken, driverName, vehicleLabel, assignedTeamId } = body;
  if (!trackToken || !driverName) {
    return new Response('Missing trackToken or driverName', { status: 400 });
  }

  const job = await getJobByTrackToken(kv, trackToken);
  if (!job) {
    return new Response('Job not found', { status: 404 });
  }

  const updated = await assignDriver(kv, job, driverName, vehicleLabel ?? '', assignedTeamId);

  const origin = url.origin;
  const driverLink = `${origin}/driver/${updated.driverToken}`;
  const trackLink = `${origin}/track/${updated.trackToken}`;

  await notifyTelegramForJob(
    kv,
    env,
    updated,
    'status_change',
    `🚚 订单已指派车队：${driverName}`,
    origin
  ).catch(() => {});

  return new Response(
    JSON.stringify({
      ok: true,
      driverLink,
      trackLink,
      job: updated,
    }),
    {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }
  );
}
