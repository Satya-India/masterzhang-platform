/**
 * POST /api/telegram/webhook
 * --------------------------
 * Receives interactive commands and inline button clicks directly from Telegram!
 * Supported commands:
 *   /start, /help  → Shows welcome & current Chat ID
 *   /id            → Shows current Chat ID (and auto-saves if Chat ID was unset)
 *   /jobs          → Lists the latest 5 bookings with interactive buttons
 * Supported inline button callbacks:
 *   st:{jobId}:{stageIdx} → Updates job stage (0..6) in real-time
 *   tm:{jobId}:{teamId}   → Assigns job to team 001 / 002 / 003 in real-time
 */

export const prerender = false;

import type { APIContext } from 'astro';
import {
  listJobs,
  getJobByTrackToken,
  updateJobAdmin,
  assignDriver,
  STAGE_DEFINITIONS,
  DRIVERS,
} from '@/lib/jobs';
import {
  getTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
  formatJobTelegramMessage,
  buildJobTelegramKeyboard,
} from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

export async function POST({ request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const kv = env?.JOBS;
  if (!kv) return new Response('OK', { status: 200 });

  let update: any;
  try {
    update = await request.json();
  } catch {
    return new Response('OK', { status: 200 });
  }

  const cfg = await getTelegramConfig(kv, env);
  if (!cfg.botToken) {
    return new Response('OK', { status: 200 });
  }

  const origin = url.origin || 'https://nexusmoving.ca';

  // 1. Handle Inline Button Callback Queries
  if (update.callback_query) {
    const cb = update.callback_query;
    const data = String(cb.data || '');
    const chatId = String(cb.message?.chat?.id || cfg.chatId);
    const messageId = cb.message?.message_id;

    try {
      if (data.startsWith('st:')) {
        const [, jobId, stageStr] = data.split(':');
        const stageIdx = Number(stageStr);
        const job = await getJobByTrackToken(kv, jobId);

        if (job && !Number.isNaN(stageIdx)) {
          const updated = await updateJobAdmin(kv, job, { stageIndex: stageIdx });
          const stageDef = STAGE_DEFINITIONS[stageIdx] || STAGE_DEFINITIONS[0];

          // Answer toast in Telegram
          await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              callback_query_id: cb.id,
              text: `✅ 订单 ${updated.jobId} 已更新为：${stageDef.code} ${stageDef.zh}`,
            }),
          });

          // Update the Telegram card in-place
          if (chatId && messageId) {
            const newText = formatJobTelegramMessage(
              updated,
              `✅ 已通过 Telegram 更新为【${stageDef.code} ${stageDef.zh}】`,
              origin
            );
            await fetch(`https://api.telegram.org/bot${cfg.botToken}/editMessageText`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                message_id: messageId,
                text: newText,
                parse_mode: 'HTML',
                disable_web_page_preview: true,
                reply_markup: buildJobTelegramKeyboard(updated, origin),
              }),
            });
          }
        }
      } else if (data.startsWith('tm:')) {
        const [, jobId, teamId] = data.split(':');
        const job = await getJobByTrackToken(kv, jobId);
        const driverPreset = DRIVERS.find((d) => d.id === teamId);

        if (job && driverPreset) {
          const updated = await assignDriver(kv, job, driverPreset.name, driverPreset.vehicle, teamId);

          await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              callback_query_id: cb.id,
              text: `🚚 已指派给：${driverPreset.name}`,
            }),
          });

          if (chatId && messageId) {
            const newText = formatJobTelegramMessage(
              updated,
              `🚚 已通过 Telegram 指派给【${driverPreset.name}】`,
              origin
            );
            await fetch(`https://api.telegram.org/bot${cfg.botToken}/editMessageText`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: chatId,
                message_id: messageId,
                text: newText,
                parse_mode: 'HTML',
                disable_web_page_preview: true,
                reply_markup: buildJobTelegramKeyboard(updated, origin),
              }),
            });
          }
        }
      }
    } catch {
      // ignore webhook callback errors
    }

    return new Response('OK', { status: 200 });
  }

  // 2. Handle Text Commands (/start, /id, /jobs)
  const msg = update.message || update.edited_message;
  if (msg && msg.text && msg.chat?.id) {
    const incomingChatId = String(msg.chat.id);
    const text = String(msg.text).trim();

    // Auto-save chatId if none was saved yet
    if (!cfg.chatId) {
      await saveTelegramConfig(kv, { chatId: incomingChatId, enabled: true }, env).catch(() => {});
    }

    if (text.startsWith('/start') || text.startsWith('/help') || text.startsWith('/id')) {
      const reply = [
        `<b>🤖 NEXUS · 张师傅智能调度机器人</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `✅ 您的当前对话 Chat ID 为：<code>${incomingChatId}</code>`,
        `（已在后台自动关联，可直接接收新订单通知）`,
        ``,
        `<b>📌 常用指令：</b>`,
        `• 发送 <code>/jobs</code> — 查看最近 5 笔预约订单并直接派单/改状态`,
        `• 发送 <code>/id</code> — 查看当前聊天或群组的 Chat ID`,
        `• <a href="${origin}/admin/dispatch">点击进入中文智能管理后台</a>`,
      ].join('\n');

      await sendTelegramMessage(cfg.botToken, incomingChatId, reply, {
        inline_keyboard: [
          [{ text: '🖥 打开智能管理后台', url: `${origin}/admin/dispatch` }],
        ],
      });
    } else if (text.startsWith('/jobs')) {
      const jobs = await listJobs(kv);
      if (jobs.length === 0) {
        await sendTelegramMessage(cfg.botToken, incomingChatId, '📭 目前暂无预约订单。');
      } else {
        const recent = jobs.slice(0, 3);
        for (const j of recent) {
          const card = formatJobTelegramMessage(j, `📋 订单查询 · ${j.jobId}`, origin);
          await sendTelegramMessage(
            cfg.botToken,
            incomingChatId,
            card,
            buildJobTelegramKeyboard(j, origin)
          );
        }
      }
    }
  }

  return new Response('OK', { status: 200 });
}
