/**
 * GET / POST / DELETE /api/admin/employees
 * ----------------------------------------
 * Employee & Crew account management for the Smart Admin Panel.
 */

export const prerender = false;

import type { APIContext } from 'astro';
import {
  getAdminSession,
  listEmployees,
  upsertEmployee,
  deleteEmployee,
  type EmployeeRole,
} from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};

export async function GET({ cookies, request, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || (session.role !== 'admin' && session.role !== 'dispatcher')) {
    return new Response(JSON.stringify({ ok: false, error: session ? '权限不足' : '未登录' }), {
      status: session ? 403 : 401,
      headers: HEADERS,
    });
  }

  const kv = env?.JOBS;
  const employees = await listEmployees(kv);

  const safeList = employees.map((e) => ({
    ...e,
    pin: '••••',
  }));

  return new Response(JSON.stringify({ ok: true, employees: safeList }), {
    status: 200,
    headers: HEADERS,
  });
}

export async function POST({ cookies, request, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || session.role !== 'admin') {
    return new Response(
      JSON.stringify({ ok: false, error: '权限不足：仅总管理员可创建或修改员工账号' }),
      { status: 403, headers: HEADERS }
    );
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 存储服务未绑定' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: '请求格式错误' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const username = String(body.username || '').trim();
  const pin = String(body.pin || '').trim();
  const name = String(body.name || '').trim();
  const role = (body.role as EmployeeRole) || 'driver';
  const teamId = String(body.teamId || username || 'all').trim();
  const vehicleLabel = String(body.vehicleLabel || '').trim();
  const phone = String(body.phone || '').trim();
  const active = body.active !== undefined ? Boolean(body.active) : true;

  if (!username || !pin || !name) {
    return new Response(
      JSON.stringify({ ok: false, error: '请填写完整的登录账号、密码/PIN码和员工姓名' }),
      { status: 400, headers: HEADERS }
    );
  }

  const updatedList = await upsertEmployee(kv, {
    id: body.id,
    username,
    pin,
    name,
    role,
    teamId,
    vehicleLabel,
    phone,
    active,
  });

  return new Response(JSON.stringify({ ok: true, employees: updatedList.map((e) => ({ ...e, pin: '••••' })) }), {
    status: 200,
    headers: HEADERS,
  });
}

export async function DELETE({ cookies, request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || session.role !== 'admin') {
    return new Response(
      JSON.stringify({ ok: false, error: '权限不足：仅总管理员可删除员工账号' }),
      { status: 403, headers: HEADERS }
    );
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 存储服务未绑定' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let id = url.searchParams.get('id') || '';
  if (!id) {
    try {
      const body = await request.json();
      id = String(body.id || body.username || '');
    } catch {
      // ignore
    }
  }

  if (!id) {
    return new Response(JSON.stringify({ ok: false, error: '缺少员工 ID' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const updatedList = await deleteEmployee(kv, id);
  return new Response(JSON.stringify({ ok: true, employees: updatedList.map((e) => ({ ...e, pin: '••••' })) }), {
    status: 200,
    headers: HEADERS,
  });
}
