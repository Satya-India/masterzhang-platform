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

export const DEFAULT_EMPLOYEES: EmployeeRecord[] = [];

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export function maskSecret(value: string): string {
  const s = String(value || '').trim();
  if (!s) return '';
  return '••••';
}

/* ------------------------------------------------------------------ */
/* Employee Management                                                  */
/* ------------------------------------------------------------------ */

export async function listEmployees(kv?: KVNamespace | null): Promise<EmployeeRecord[]> {
  if (!kv) return [];
  try {
    const raw = await kv.get(EMPLOYEES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed as EmployeeRecord[];
    }
    return [];
  } catch {
    return [];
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

function getAdminSigningSecret(env: Record<string, any> | undefined): string {
  return String(
    env?.ADMIN_SESSION_SECRET ||
    env?.PROJECT_CONTEXT_SECRET ||
    env?.ADMIN_PASSWORD ||
    ''
  ).trim();
}

async function signSessionHmac(secret: string, payloadB64: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(`v3.${payloadB64}`));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifySessionHmac(secret: string, payloadB64: string, sigHex: string): Promise<boolean> {
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return false;
  const sigBytes = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    sigBytes[i] = parseInt(sigHex.slice(i * 2, i * 2 + 2), 16);
  }
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  return crypto.subtle.verify('HMAC', key, sigBytes, enc.encode(`v3.${payloadB64}`));
}

async function encodeSession(session: AdminSession, secret: string): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    u: session.username,
    n: session.name,
    r: session.role,
    t: session.teamId,
    v: session.vehicleLabel || '',
    iat: nowSec,
    exp: nowSec + 60 * 60 * 24 * 14,
  });
  const payloadB64 = toBase64Url(payload);
  const sigHex = await signSessionHmac(secret, payloadB64);
  return `v3.${payloadB64}.${sigHex}`;
}

async function decodeSession(cookieVal: string, secret: string): Promise<AdminSession | null> {
  if (!cookieVal || !secret) return null;

  if (cookieVal.startsWith('v3.')) {
    const parts = cookieVal.split('.');
    if (parts.length !== 3) return null;
    const [, payloadB64, sigHex] = parts;
    if (!payloadB64 || !sigHex) return null;
    try {
      const valid = await verifySessionHmac(secret, payloadB64, sigHex);
      if (!valid) return null;
      const raw = fromBase64Url(payloadB64);
      const data = JSON.parse(raw);
      const nowSec = Math.floor(Date.now() / 1000);
      if (!data || !data.u || !data.r || typeof data.exp !== 'number' || data.exp <= nowSec) {
        return null;
      }
      return {
        authenticated: true,
        username: String(data.u),
        name: String(data.n || data.u),
        role: (data.r as EmployeeRole) || 'driver',
        teamId: String(data.t || 'all'),
        vehicleLabel: String(data.v || ''),
      };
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
  const masterPass = String(env?.ADMIN_PASSWORD || '').trim();
  const signingSecret = getAdminSigningSecret(env);
  if (!signingSecret) return null;

  const cleanUser = (usernameInput || '').trim();
  const cleanPass = (passwordInput || '').trim();
  if (!cleanPass) return null;

  // 1. Check Master Admin password (strictly requires configured ADMIN_PASSWORD secret)
  if (
    masterPass &&
    (!cleanUser || cleanUser.toLowerCase() === 'admin' || cleanUser.toLowerCase() === 'boss' || cleanUser === '管理员') &&
    timingSafeEqualStr(cleanPass, masterPass)
  ) {
    const session: AdminSession = {
      authenticated: true,
      username: 'admin',
      name: '总管理员 (Boss Admin)',
      role: 'admin',
      teamId: 'all',
      vehicleLabel: 'NEXUS 总部最高权限',
    };
    return { session, cookieValue: await encodeSession(session, signingSecret) };
  }

  // 2. Check Employee list in KV (requires explicit username or teamId match)
  if (!cleanUser) return null;
  const employees = await listEmployees(kv);
  const matched = employees.find((emp) => {
    if (!emp.active || !emp.pin) return false;
    const uMatch =
      emp.username.toLowerCase() === cleanUser.toLowerCase() ||
      emp.teamId.toLowerCase() === cleanUser.toLowerCase();
    return uMatch && timingSafeEqualStr(cleanPass, emp.pin);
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
    return { session, cookieValue: await encodeSession(session, signingSecret) };
  }

  return null;
}

export async function getAdminSession(
  cookies: { get(name: string): { value: string } | undefined },
  request: Request | undefined,
  env: Record<string, any>
): Promise<AdminSession | null> {
  const signingSecret = getAdminSigningSecret(env);
  if (!signingSecret) return null;

  const cookieVal = cookies.get('mz_admin')?.value;
  if (cookieVal) {
    const decoded = await decodeSession(cookieVal, signingSecret);
    if (decoded) return decoded;
  }

  const headerKey = request?.headers.get('x-admin-key');
  if (headerKey) {
    const decoded = await decodeSession(headerKey, signingSecret);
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
