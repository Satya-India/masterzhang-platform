/**
 * src/lib/admin.ts
 * ----------------
 * Smart Admin Panel helpers:
 * 1. Multi-role Employee & Admin Authentication (Admin / Dispatcher / Driver Crew)
 * 2. Employee Account Management in Cloudflare KV ('employees:list')
 * 3. Telegram Bot Integration & Interactive Notifications ('config:telegram')
 */

import {
  type KVNamespace,
  type JobRecord,
  getTrackingStageIndex,
  STAGE_DEFINITIONS,
} from './jobs';

export type EmployeeRole = 'admin' | 'dispatcher' | 'driver';

export interface EmployeeRecord {
  id: string;
  username: string;      // Login ID (e.g. '001', '002', '003', 'dispatch', 'zhang')
  pin: string;           // Login password / PIN
  name: string;          // Display name in Chinese/English, e.g. '张师傅团队 · 001'
  role: EmployeeRole;    // 'admin' | 'dispatcher' | 'driver'
  teamId: string;        // 'all' | '001' | '002' | '003' | custom
  vehicleLabel: string;  // e.g. '厢式货车 — GTA 西区 (Box Truck)'
  phone: string;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface AdminSession {
  authenticated: boolean;
  username: string;
  name: string;
  role: EmployeeRole;
  teamId: string;
  vehicleLabel?: string;
}

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  enabled: boolean;
  notifyNewBooking: boolean;
  notifyTermsAgreed: boolean;
  notifyStatusChange: boolean;
  notifyPartner: boolean;
  botUsername?: string;
  webhookUrl?: string;
  updatedAt?: string;
}

const EMPLOYEES_KEY = 'employees:list';
const TELEGRAM_CONFIG_KEY = 'config:telegram';
const DEFAULT_MASTER_PASS = 'Lin@2008!';

export const DEFAULT_EMPLOYEES: EmployeeRecord[] = [
  {
    id: 'emp-dispatch',
    username: 'dispatch',
    pin: '2026',
    name: '总调度员 (Central Dispatch)',
    role: 'dispatcher',
    teamId: 'all',
    vehicleLabel: 'NEXUS 中央调度中心',
    phone: '416-555-0100',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-001',
    username: '001',
    pin: '1001',
    name: '张师傅团队 · 001 (Master Zhang)',
    role: 'driver',
    teamId: '001',
    vehicleLabel: '厢式货车 — GTA 西区 (Box Truck)',
    phone: '416-555-0101',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-002',
    username: '002',
    pin: '1002',
    name: '李师傅团队 · 002 (Master Li)',
    role: 'driver',
    teamId: '002',
    vehicleLabel: '皮卡加拖车 — GTA 东区 (Pickup & Trailer)',
    phone: '416-555-0102',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'emp-003',
    username: '003',
    pin: '1003',
    name: '王师傅团队 · 003 (Master Wang)',
    role: 'driver',
    teamId: '003',
    vehicleLabel: '货运面包车 — GTA 中区 (Cargo Van)',
    phone: '416-555-0103',
    active: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/* ------------------------------------------------------------------ */
/* Employee Management                                                  */
/* ------------------------------------------------------------------ */

export async function listEmployees(kv?: KVNamespace | null): Promise<EmployeeRecord[]> {
  if (!kv) return DEFAULT_EMPLOYEES;
  try {
    const raw = await kv.get(EMPLOYEES_KEY);
    if (!raw) {
      await kv.put(EMPLOYEES_KEY, JSON.stringify(DEFAULT_EMPLOYEES));
      return DEFAULT_EMPLOYEES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as EmployeeRecord[];
    }
    return DEFAULT_EMPLOYEES;
  } catch {
    return DEFAULT_EMPLOYEES;
  }
}

export async function saveEmployeesList(kv: KVNamespace, list: EmployeeRecord[]): Promise<void> {
  await kv.put(EMPLOYEES_KEY, JSON.stringify(list));
}

export async function upsertEmployee(
  kv: KVNamespace,
  input: Partial<EmployeeRecord> & { username: string; pin: string; name: string }
): Promise<EmployeeRecord[]> {
  const list = await listEmployees(kv);
  const cleanUser = input.username.trim();
  const existingIdx = list.findIndex(
    (e) => (input.id && e.id === input.id) || e.username.toLowerCase() === cleanUser.toLowerCase()
  );

  const now = new Date().toISOString();
  if (existingIdx >= 0) {
    const prev = list[existingIdx];
    list[existingIdx] = {
      ...prev,
      username: cleanUser,
      pin: input.pin.trim() || prev.pin,
      name: input.name.trim() || prev.name,
      role: (input.role as EmployeeRole) || prev.role,
      teamId: input.teamId?.trim() || prev.teamId || 'all',
      vehicleLabel: input.vehicleLabel?.trim() ?? prev.vehicleLabel,
      phone: input.phone?.trim() ?? prev.phone,
      active: input.active !== undefined ? Boolean(input.active) : prev.active,
    };
  } else {
    const newEmp: EmployeeRecord = {
      id: input.id || `emp-${Date.now().toString(36)}`,
      username: cleanUser,
      pin: input.pin.trim(),
      name: input.name.trim(),
      role: (input.role as EmployeeRole) || 'driver',
      teamId: input.teamId?.trim() || cleanUser,
      vehicleLabel: input.vehicleLabel?.trim() || 'NEXUS 专属服务车队',
      phone: input.phone?.trim() || '',
      active: input.active !== undefined ? Boolean(input.active) : true,
      createdAt: now,
    };
    list.push(newEmp);
  }

  await saveEmployeesList(kv, list);
  return list;
}

export async function deleteEmployee(kv: KVNamespace, idOrUsername: string): Promise<EmployeeRecord[]> {
  const list = await listEmployees(kv);
  const filtered = list.filter((e) => e.id !== idOrUsername && e.username !== idOrUsername);
  await saveEmployeesList(kv, filtered);
  return filtered;
}

/* ------------------------------------------------------------------ */
/* Session & Authentication                                             */
/* ------------------------------------------------------------------ */

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): string {
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeSession(session: AdminSession, secret: string): string {
  const payload = JSON.stringify({
    u: session.username,
    n: session.name,
    r: session.role,
    t: session.teamId,
    v: session.vehicleLabel || '',
    s: secret.slice(0, 6),
  });
  return 'v2.' + toBase64Url(payload);
}

function decodeSession(cookieVal: string, secret: string): AdminSession | null {
  if (!cookieVal) return null;

  // Backward compatibility: raw password in cookie
  if (cookieVal === secret || cookieVal === DEFAULT_MASTER_PASS) {
    return {
      authenticated: true,
      username: 'admin',
      name: '系统总管理员 (Boss)',
      role: 'admin',
      teamId: 'all',
      vehicleLabel: 'NEXUS 总部管理',
    };
  }

  if (cookieVal.startsWith('v2.')) {
    try {
      const raw = fromBase64Url(cookieVal.slice(3));
      const data = JSON.parse(raw);
      if (data && data.u && data.r) {
        return {
          authenticated: true,
          username: String(data.u),
          name: String(data.n || data.u),
          role: (data.r as EmployeeRole) || 'driver',
          teamId: String(data.t || 'all'),
          vehicleLabel: String(data.v || ''),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function authenticateCredentials(
  kv: KVNamespace | null | undefined,
  env: Record<string, any>,
  usernameInput: string,
  passwordInput: string
): Promise<{ session: AdminSession; cookieValue: string } | null> {
  const masterPass = String(env?.ADMIN_PASSWORD || DEFAULT_MASTER_PASS).trim();
  const cleanUser = (usernameInput || '').trim();
  const cleanPass = (passwordInput || '').trim();

  if (!cleanPass) return null;

  // 1. Check Master Admin password (works when username is empty, 'admin', 'boss', or anything if password matches master password)
  if (
    (!cleanUser || cleanUser.toLowerCase() === 'admin' || cleanUser.toLowerCase() === 'boss' || cleanUser === '管理员') &&
    (cleanPass === masterPass || cleanPass === DEFAULT_MASTER_PASS)
  ) {
    const session: AdminSession = {
      authenticated: true,
      username: 'admin',
      name: '总管理员 (Boss Admin)',
      role: 'admin',
      teamId: 'all',
      vehicleLabel: 'NEXUS 总部最高权限',
    };
    return { session, cookieValue: encodeSession(session, masterPass) };
  }

  // Also allow master password even if username wasn't 'admin'
  if (cleanPass === masterPass || cleanPass === DEFAULT_MASTER_PASS) {
    const session: AdminSession = {
      authenticated: true,
      username: 'admin',
      name: '总管理员 (Boss Admin)',
      role: 'admin',
      teamId: 'all',
      vehicleLabel: 'NEXUS 总部最高权限',
    };
    return { session, cookieValue: encodeSession(session, masterPass) };
  }

  // 2. Check Employee list in KV
  const employees = await listEmployees(kv);
  const matched = employees.find((emp) => {
    if (!emp.active) return false;
    const uMatch =
      emp.username.toLowerCase() === cleanUser.toLowerCase() ||
      emp.teamId.toLowerCase() === cleanUser.toLowerCase() ||
      (!cleanUser && emp.pin === cleanPass);
    return uMatch && emp.pin === cleanPass;
  });

  if (matched) {
    if (kv) {
      matched.lastLoginAt = new Date().toISOString();
      await saveEmployeesList(kv, employees).catch(() => {});
    }
    const session: AdminSession = {
      authenticated: true,
      username: matched.username,
      name: matched.name,
      role: matched.role,
      teamId: matched.teamId || 'all',
      vehicleLabel: matched.vehicleLabel,
    };
    return { session, cookieValue: encodeSession(session, masterPass) };
  }

  return null;
}

export function getAdminSession(
  cookies: { get(name: string): { value: string } | undefined },
  request: Request | undefined,
  env: Record<string, any>
): AdminSession | null {
  const masterPass = String(env?.ADMIN_PASSWORD || DEFAULT_MASTER_PASS).trim();
  const cookieVal = cookies.get('mz_admin')?.value;
  if (cookieVal) {
    const decoded = decodeSession(cookieVal, masterPass);
    if (decoded) return decoded;
  }

  const headerKey = request?.headers.get('x-admin-key');
  if (headerKey) {
    const decoded = decodeSession(headerKey, masterPass);
    if (decoded) return decoded;
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Telegram Bot Integration                                             */
/* ------------------------------------------------------------------ */

export async function getTelegramConfig(
  kv: KVNamespace | null | undefined,
  env?: Record<string, any>
): Promise<TelegramConfig> {
  const defaultCfg: TelegramConfig = {
    botToken: String(env?.TELEGRAM_BOT_TOKEN || '').trim(),
    chatId: String(env?.TELEGRAM_CHAT_ID || '').trim(),
    enabled: Boolean(env?.TELEGRAM_BOT_TOKEN && env?.TELEGRAM_CHAT_ID),
    notifyNewBooking: true,
    notifyTermsAgreed: true,
    notifyStatusChange: true,
    notifyPartner: true,
  };

  if (!kv) return defaultCfg;
  try {
    const raw = await kv.get(TELEGRAM_CONFIG_KEY);
    if (!raw) return defaultCfg;
    const saved = JSON.parse(raw) as Partial<TelegramConfig>;
    const botToken = (saved.botToken ?? defaultCfg.botToken).trim();
    const chatId = (saved.chatId ?? defaultCfg.chatId).trim();
    return {
      botToken,
      chatId,
      enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : Boolean(botToken && chatId),
      notifyNewBooking: saved.notifyNewBooking !== undefined ? Boolean(saved.notifyNewBooking) : true,
      notifyTermsAgreed: saved.notifyTermsAgreed !== undefined ? Boolean(saved.notifyTermsAgreed) : true,
      notifyStatusChange: saved.notifyStatusChange !== undefined ? Boolean(saved.notifyStatusChange) : true,
      notifyPartner: saved.notifyPartner !== undefined ? Boolean(saved.notifyPartner) : true,
      botUsername: saved.botUsername,
      webhookUrl: saved.webhookUrl,
      updatedAt: saved.updatedAt,
    };
  } catch {
    return defaultCfg;
  }
}

export async function saveTelegramConfig(
  kv: KVNamespace,
  input: Partial<TelegramConfig>,
  env?: Record<string, any>
): Promise<TelegramConfig> {
  const current = await getTelegramConfig(kv, env);
  const next: TelegramConfig = {
    ...current,
    ...input,
    botToken: (input.botToken !== undefined ? input.botToken : current.botToken).trim(),
    chatId: (input.chatId !== undefined ? input.chatId : current.chatId).trim(),
    updatedAt: new Date().toISOString(),
  };
  await kv.put(TELEGRAM_CONFIG_KEY, JSON.stringify(next));
  return next;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const SERVICE_NAME_ZH: Record<string, string> = {
  move: '🚚 搬家与货运 (Moving)',
  moving: '🚚 搬家与货运 (Moving)',
  clean: '🧹 清洁与杂物清运 (Cleanup)',
  cleanup: '🧹 清洁与杂物清运 (Cleanup)',
  snow: '❄️ 冬季除雪撒盐 (Snow)',
  yard: '🌿 园艺与草坪维护 (Yard)',
  partner: '🤝 商业合作咨询 (Partner)',
};

export function formatServiceTypeZh(serviceType: string, services?: string[]): string {
  const items = services && services.length > 0 ? services : (serviceType || 'move').split(',');
  return items
    .map((s) => SERVICE_NAME_ZH[s.trim().toLowerCase()] || s.trim())
    .join(' + ');
}

export function formatJobTelegramMessage(
  job: JobRecord,
  eventTitle = '🔔 订单动态更新',
  baseUrl = 'https://nexusmoving.ca'
): string {
  const stageIdx = getTrackingStageIndex(job);
  const stageDef = STAGE_DEFINITIONS[stageIdx] || STAGE_DEFINITIONS[0];
  const serviceZh = formatServiceTypeZh(job.serviceType, job.services);
  const estimateStr = typeof job.estimate === 'number' ? `$${job.estimate} CAD` : '待人工确认';
  const rulesStr = job.termsAccepted ? '✅ 已签署同意' : '⏳ 待客户签署';
  const scheduleStr = job.scheduledAt ? escapeHtml(job.scheduledAt) : '待排期确认 (TBD)';
  const gpsStr =
    job.lat && job.lng
      ? `🟢 已开启 (${job.lat.toFixed(4)}, ${job.lng.toFixed(4)})`
      : '⚪ 暂未上报定位';

  const trackLink = `${baseUrl}/track/${job.trackToken}/`;
  const driverLink = `${baseUrl}/driver/${job.driverToken}/`;
  const adminLink = `${baseUrl}/admin/dispatch`;

  return [
    `<b>${escapeHtml(eventTitle)}</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📋 <b>订单编号：</b><code>${escapeHtml(job.jobId)}</code>`,
    `📊 <b>当前阶段：</b><b>${stageDef.code} · ${stageDef.zh}</b> (${stageDef.en})`,
    `🛠 <b>服务项目：</b>${escapeHtml(serviceZh)}`,
    `💰 <b>预估报价：</b><b>${escapeHtml(estimateStr)}</b>`,
    `✍️ <b>搬家规则：</b>${rulesStr}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `👤 <b>客户姓名：</b>${escapeHtml(job.customerName)}`,
    `📞 <b>联系电话：</b>${escapeHtml(job.customerPhone)}`,
    `📍 <b>服务地址：</b>${escapeHtml(job.serviceAddress)}`,
    `📅 <b>预约时间：</b>${scheduleStr}`,
    `🚚 <b>负责车队：</b>${escapeHtml(job.driverName || '待指派')} (${escapeHtml(job.vehicleLabel || '-')})`,
    `📡 <b>实时定位：</b>${gpsStr}`,
    job.notes ? `📝 <b>订单备注：</b>${escapeHtml(job.notes)}` : '',
    job.adminNotes ? `🔒 <b>内部备注：</b>${escapeHtml(job.adminNotes)}` : '',
    `━━━━━━━━━━━━━━━━━━━━`,
    `🔗 <a href="${trackLink}">客户追踪页</a> ｜ <a href="${driverLink}">司机GPS上报端</a> ｜ <a href="${adminLink}">智能管理后台</a>`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildJobTelegramKeyboard(job: JobRecord, baseUrl = 'https://nexusmoving.ca') {
  const id = job.jobId || job.trackToken.slice(0, 8);
  return {
    inline_keyboard: [
      [
        { text: '03 ✅ 确认订单', callback_data: `st:${id}:2` },
        { text: '04 📅 设为已排期', callback_data: `st:${id}:3` },
        { text: '05 🚀 团队出发', callback_data: `st:${id}:4` },
      ],
      [
        { text: '06 🔨 服务进行中', callback_data: `st:${id}:5` },
        { text: '07 🏁 标记已完成', callback_data: `st:${id}:6` },
      ],
      [
        { text: '🚚 派给001张师傅', callback_data: `tm:${id}:001` },
        { text: '🚚 派给002李师傅', callback_data: `tm:${id}:002` },
        { text: '🚚 派给003王师傅', callback_data: `tm:${id}:003` },
      ],
      [
        { text: '📍 客户追踪页', url: `${baseUrl}/track/${job.trackToken}/` },
        { text: '📱 司机定位端', url: `${baseUrl}/driver/${job.driverToken}/` },
      ],
    ],
  };
}

export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  htmlText: string,
  replyMarkup?: any
): Promise<{ ok: boolean; error?: string; result?: any }> {
  if (!botToken || !chatId) {
    return { ok: false, error: '未配置 Bot Token 或 Chat ID' };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
    const data: any = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data?.description || `Telegram HTTP ${res.status}` };
    }
    return { ok: true, result: data.result };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Telegram 网络请求失败' };
  }
}

export async function notifyTelegramForJob(
  kv: KVNamespace | null | undefined,
  env: Record<string, any> | undefined,
  job: JobRecord,
  eventType: 'new_booking' | 'terms_agreed' | 'status_change' | 'partner' | 'manual',
  customTitle?: string,
  baseUrl = 'https://nexusmoving.ca'
): Promise<{ ok: boolean; error?: string }> {
  const cfg = await getTelegramConfig(kv, env);
  if (!cfg.botToken || !cfg.chatId) {
    return { ok: false, error: 'Telegram Bot 尚未绑定' };
  }
  if (!cfg.enabled && eventType !== 'manual') {
    return { ok: false, error: 'Telegram 自动通知已关闭' };
  }
  if (eventType === 'new_booking' && !cfg.notifyNewBooking) return { ok: false };
  if (eventType === 'terms_agreed' && !cfg.notifyTermsAgreed) return { ok: false };
  if (eventType === 'status_change' && !cfg.notifyStatusChange) return { ok: false };
  if (eventType === 'partner' && !cfg.notifyPartner) return { ok: false };

  const defaultTitles: Record<typeof eventType, string> = {
    new_booking: '🆕 收到新预约订单！',
    terms_agreed: '✍️ 客户已签署同意《搬家规则》',
    status_change: '🔄 订单进度/调度已更新',
    partner: '🤝 收到新商业合作咨询',
    manual: '📢 管理员手动推送订单卡片',
  };

  const text = formatJobTelegramMessage(job, customTitle || defaultTitles[eventType], baseUrl);
  const keyboard = buildJobTelegramKeyboard(job, baseUrl);

  // Supports multiple comma/space separated Chat IDs so you & your boss both receive alerts!
  const targetChats = cfg.chatId.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  if (targetChats.length === 0) {
    return { ok: false, error: '未配置有效 Chat ID' };
  }

  let finalRes: { ok: boolean; error?: string } = { ok: true };
  for (const cid of targetChats) {
    const res = await sendTelegramMessage(cfg.botToken, cid, text, keyboard);
    if (!res.ok) finalRes = res;
  }
  return finalRes;
}
