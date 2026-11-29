/**
 * GET / PATCH / DELETE /api/admin/jobs
 * ------------------------------------
 * Smart Admin Job Management API:
 * - GET: list all jobs (or team-filtered jobs for drivers)
 * - PATCH: update stageIndex (0..6), status, price, schedule, driver, notes, or push to Telegram
 * - DELETE: delete a test or cancelled order
 */

export const prerender = false;

import type { APIContext } from 'astro';
import {
  listJobs,
  getJobByTrackToken,
  updateJobAdmin,
  deleteJob,
  getTrackingStageIndex,
  STAGE_DEFINITIONS,
} from '@/lib/jobs';
import { getAdminSession, notifyTelegramForJob } from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

export async function GET({ cookies, request, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session) {
    return new Response(JSON.stringify({ ok: false, error: '未登录或会话已过期' }), {
      status: 401,
      headers: HEADERS,
    });
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 存储服务未绑定' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let jobs = await listJobs(kv);

  // If logged in as a specific team driver (not 'all'), filter jobs relevant to their team or unassigned
  if (session.role === 'driver' && session.teamId && session.teamId !== 'all') {
    const teamTag = session.teamId.toLowerCase();
    jobs = jobs.filter(
      (j) =>
        (j.assignedTeamId && j.assignedTeamId.toLowerCase() === teamTag) ||
        (j.driverName && j.driverName.toLowerCase().includes(teamTag)) ||
        (j.notes && j.notes.toLowerCase().includes(teamTag))
    );
  }

  const enriched = jobs.map((j) => ({
    ...j,
    stageIndex: getTrackingStageIndex(j),
  }));

  return new Response(
    JSON.stringify({
      ok: true,
      session,
      jobs: enriched,
    }),
    { status: 200, headers: HEADERS }
  );
}

export async function PATCH({ cookies, request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session) {
    return new Response(JSON.stringify({ ok: false, error: '未登录或无权限' }), {
      status: 401,
      headers: HEADERS,
    });
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 存储服务不可用' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: '无效的 JSON 数据' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const tokenOrId = String(body.trackToken || body.jobId || body.id || '').trim();
  if (!tokenOrId) {
    return new Response(JSON.stringify({ ok: false, error: '缺少订单编号或 Token' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const job = await getJobByTrackToken(kv, tokenOrId);
  if (!job) {
    return new Response(JSON.stringify({ ok: false, error: '未找到该订单' }), {
      status: 404,
      headers: HEADERS,
    });
  }

  if (session.role === 'driver') {
    const teamTag = (session.teamId || '').toLowerCase();
    const ownsJob =
      teamTag &&
      ((job.assignedTeamId && job.assignedTeamId.toLowerCase() === teamTag) ||
        (job.driverName && job.driverName.toLowerCase().includes(teamTag)) ||
        (job.notes && job.notes.toLowerCase().includes(teamTag)));
    if (!ownsJob) {
      return new Response(JSON.stringify({ ok: false, error: '权限不足：仅可更新所属车队的订单' }), {
        status: 403,
        headers: HEADERS,
      });
    }
  }

  // Manual push to Telegram
  if (body.action === 'notify_telegram') {
    const tgRes = await notifyTelegramForJob(
      kv,
      env,
      job,
      'manual',
      `📢 调度中心推送 (${session.name})`,
      url.origin
    );
    if (!tgRes.ok) {
      return new Response(
        JSON.stringify({ ok: false, error: tgRes.error || 'Telegram 推送失败，请检查机器人配置' }),
        { status: 400, headers: HEADERS }
      );
    }
    return new Response(JSON.stringify({ ok: true, message: '已成功推送到 Telegram！' }), {
      status: 200,
      headers: HEADERS,
    });
  }

  const prevStage = getTrackingStageIndex(job);
  const updated = await updateJobAdmin(kv, job, {
    stageIndex: typeof body.stageIndex === 'number' ? body.stageIndex : undefined,
    status: body.status,
    termsAccepted: body.termsAccepted,
    scheduledAt: body.scheduledAt,
    estimate: body.estimate !== undefined ? (body.estimate === '' || body.estimate === null ? null : Number(body.estimate)) : undefined,
    driverName: body.driverName,
    vehicleLabel: body.vehicleLabel,
    assignedTeamId: body.assignedTeamId,
    notes: body.notes,
    adminNotes: body.adminNotes,
    serviceAddress: body.serviceAddress,
    customerName: body.customerName,
    customerPhone: body.customerPhone,
  });

  const newStage = getTrackingStageIndex(updated);
  const stageDef = STAGE_DEFINITIONS[newStage] || STAGE_DEFINITIONS[0];

  if (prevStage !== newStage || body.driverName !== undefined) {
    await notifyTelegramForJob(
      kv,
      env,
      updated,
      'status_change',
      `🔄 进度更新为【${stageDef.code} ${stageDef.zh}】· 操作人：${session.name}`,
      url.origin
    ).catch(() => {});
  }

  return new Response(
    JSON.stringify({
      ok: true,
      job: {
        ...updated,
        stageIndex: newStage,
      },
    }),
    { status: 200, headers: HEADERS }
  );
}

export async function DELETE({ cookies, request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || session.role === 'driver') {
    return new Response(JSON.stringify({ ok: false, error: '仅管理员或调度员可删除订单' }), {
      status: 403,
      headers: HEADERS,
    });
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 不可用' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let tokenOrId = url.searchParams.get('trackToken') || url.searchParams.get('id') || '';
  if (!tokenOrId) {
    try {
      const body = await request.json();
      tokenOrId = String(body.trackToken || body.id || '');
    } catch {
      // ignore
    }
  }

  if (!tokenOrId) {
    return new Response(JSON.stringify({ ok: false, error: '缺少订单标识' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const removed = await deleteJob(kv, tokenOrId);
  return new Response(JSON.stringify({ ok: removed }), {
    status: removed ? 200 : 404,
    headers: HEADERS,
  });
}
