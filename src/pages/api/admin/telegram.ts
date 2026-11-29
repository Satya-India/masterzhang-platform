/**
 * GET / POST /api/admin/telegram
 * ------------------------------
 * Manage Telegram Bot integration from the Smart Admin Panel:
 * - GET: read current config
 * - POST action='save': save Bot Token, Chat ID, and notification toggles
 * - POST action='detect_chat': auto-detect Chat ID & Bot username via Telegram API
 * - POST action='test': send a test notification card to Telegram
 * - POST action='bind_webhook': bind /api/telegram/webhook for interactive inline buttons
 */

export const prerender = false;

import type { APIContext } from 'astro';
import {
  getAdminSession,
  getTelegramConfig,
  maskSecret,
  saveTelegramConfig,
  sendTelegramMessage,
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
  const config = await getTelegramConfig(kv, env);

  return new Response(
    JSON.stringify({
      ok: true,
      config: { ...config, botToken: maskSecret(config.botToken) },
    }),
    { status: 200, headers: HEADERS }
  );
}

export async function POST({ cookies, request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const session = await getAdminSession(cookies, request, env);
  if (!session || (session.role !== 'admin' && session.role !== 'dispatcher')) {
    return new Response(
      JSON.stringify({ ok: false, error: '仅管理员或调度员可配置 Telegram 机器人' }),
      { status: 403, headers: HEADERS }
    );
  }

  const kv = env?.JOBS;
  if (!kv) {
    return new Response(JSON.stringify({ ok: false, error: 'KV 存储不可用' }), {
      status: 503,
      headers: HEADERS,
    });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: '无效的请求数据' }), {
      status: 400,
      headers: HEADERS,
    });
  }

  const action = String(body.action || 'save');
  const current = await getTelegramConfig(kv, env);
  const rawToken = typeof body.botToken === 'string' ? body.botToken.trim() : '';
  const botToken = rawToken && rawToken !== '••••' ? rawToken : current.botToken;
  const chatId = String(body.chatId !== undefined ? body.chatId : current.chatId).trim();

  // 1. Auto-detect Chat ID from latest message sent to the Bot
  if (action === 'detect_chat') {
    if (!botToken) {
      return new Response(
        JSON.stringify({ ok: false, error: '请先输入从 @BotFather 获取的 Bot Token' }),
        { status: 400, headers: HEADERS }
      );
    }

    try {
      // Check bot info first
      const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
      const meData: any = await meRes.json();
      if (!meData.ok) {
        return new Response(
          JSON.stringify({ ok: false, error: `Bot Token 无效：${meData.description || '请检查 Token'}` }),
          { status: 400, headers: HEADERS }
        );
      }
      const botUsername = meData.result?.username || '';

      // Temporarily remove webhook if active so getUpdates works
      await fetch(`https://api.telegram.org/bot${botToken}/deleteWebhook`).catch(() => {});

      const updRes = await fetch(`https://api.telegram.org/bot${botToken}/getUpdates?limit=20`);
      const updData: any = await updRes.json();
      const updates: any[] = Array.isArray(updData.result) ? updData.result : [];

      let detectedChatId = '';
      let detectedChatTitle = '';

      for (let i = updates.length - 1; i >= 0; i--) {
        const u = updates[i];
        const chat =
          u.message?.chat ||
          u.edited_message?.chat ||
          u.channel_post?.chat ||
          u.my_chat_member?.chat ||
          u.callback_query?.message?.chat;
        if (chat && chat.id) {
          detectedChatId = String(chat.id);
          detectedChatTitle =
            chat.title ||
            [chat.first_name, chat.last_name].filter(Boolean).join(' ') ||
            chat.username ||
            detectedChatId;
          break;
        }
      }

      if (!detectedChatId) {
        return new Response(
          JSON.stringify({
            ok: false,
            botUsername,
            error: `已验证机器人 @${botUsername}，但暂未收到您的消息。请先在 Telegram 打开 @${botUsername} 点击【Start / 开始】或发送任意消息，然后再点一次“自动检测 Chat ID”！`,
          }),
          { status: 400, headers: HEADERS }
        );
      }

      const saved = await saveTelegramConfig(
        kv,
        {
          botToken,
          chatId: detectedChatId,
          botUsername,
          enabled: true,
        },
        env
      );

      return new Response(
        JSON.stringify({
          ok: true,
          chatId: detectedChatId,
          chatTitle: detectedChatTitle,
          botUsername,
          config: saved,
          message: `✅ 成功识别对话：${detectedChatTitle} (Chat ID: ${detectedChatId})`,
        }),
        { status: 200, headers: HEADERS }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ ok: false, error: err?.message || '连接 Telegram 接口失败' }),
        { status: 500, headers: HEADERS }
      );
    }
  }

  // 2. Bind Interactive Webhook
  if (action === 'bind_webhook') {
    if (!botToken) {
      return new Response(
        JSON.stringify({ ok: false, error: '请先填写 Bot Token' }),
        { status: 400, headers: HEADERS }
      );
    }
    const webhookUrl = `${url.origin}/api/telegram/webhook`;
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          allowed_updates: ['message', 'callback_query'],
        }),
      });
      const data: any = await res.json();
      if (!data.ok) {
        return new Response(
          JSON.stringify({ ok: false, error: data.description || 'Webhook 绑定失败' }),
          { status: 400, headers: HEADERS }
        );
      }
      const saved = await saveTelegramConfig(kv, { botToken, chatId, webhookUrl, enabled: true }, env);
      return new Response(
        JSON.stringify({
          ok: true,
          webhookUrl,
          config: { ...saved, botToken: maskSecret(saved.botToken) },
          message: `✅ 已激活双向交互 Webhook (${webhookUrl})！现在您可以直接在 Telegram 点击按钮改状态、派单或发送 /jobs 查询订单。`,
        }),
        { status: 200, headers: HEADERS }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ ok: false, error: err?.message || '设置 Webhook 失败' }),
        { status: 500, headers: HEADERS }
      );
    }
  }

  // 3. Send Test Notification
  if (action === 'test') {
    if (!botToken || !chatId) {
      return new Response(
        JSON.stringify({ ok: false, error: '请先填写 Bot Token 和 Chat ID（或点击自动检测 Chat ID）' }),
        { status: 400, headers: HEADERS }
      );
    }

    const saved = await saveTelegramConfig(
      kv,
      {
        botToken,
        chatId,
        enabled: true,
      },
      env
    );

    const testHtml = [
      `<b>🎉 NEXUS · 张师傅智能后台 Telegram 联动成功！</b>`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `✅ <b>连接状态：</b>已实时连通 Cloudflare 生产环境`,
      `👤 <b>操作人员：</b>${session.name}`,
      `🕒 <b>测试时间：</b>${new Date().toLocaleString('zh-CN', { timeZone: 'America/Toronto' })} (多伦多时间)`,
      `━━━━━━━━━━━━━━━━━━━━`,
      `💡 <b>智能功能已就绪：</b>`,
      `1️⃣ 客户在网站提交预约或签署搬家规则时，您将第一时间收到通知卡片`,
      `2️⃣ 通知卡片自带【确认订单 / 设为已排期 / 指派张师傅·李师傅·王师傅】快捷按钮`,
      `3️⃣ 您也可以随时在聊天框发送 <code>/jobs</code> 查看最新订单，或发送 <code>/id</code> 查看群组 ID`,
    ].join('\n');

    const sendRes = await sendTelegramMessage(botToken, chatId, testHtml, {
      inline_keyboard: [
        [
          { text: '🖥 打开智能管理后台', url: `${url.origin}/admin/dispatch` },
          { text: '🌐 打开官方网站', url: `${url.origin}/` },
        ],
      ],
    });

    if (!sendRes.ok) {
      return new Response(
        JSON.stringify({ ok: false, error: `发送失败：${sendRes.error}` }),
        { status: 400, headers: HEADERS }
      );
    }

    return new Response(
      JSON.stringify({
        ok: true,
        config: { ...saved, botToken: maskSecret(saved.botToken) },
        message: '🎉 测试通知已成功发送到您的 Telegram！请打开手机查看。',
      }),
      { status: 200, headers: HEADERS }
    );
  }

  // 4. Default: Save configuration
  let botUsername = current.botUsername;
  if (botToken && botToken !== current.botToken) {
    try {
      const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
      const meData: any = await meRes.json();
      if (meData.ok && meData.result?.username) {
        botUsername = meData.result.username;
      }
    } catch {
      // ignore
    }
  }

  const saved = await saveTelegramConfig(
    kv,
    {
      botToken,
      chatId,
      botUsername,
      enabled: body.enabled !== undefined ? Boolean(body.enabled) : Boolean(botToken && chatId),
      notifyNewBooking: body.notifyNewBooking !== undefined ? Boolean(body.notifyNewBooking) : current.notifyNewBooking,
      notifyTermsAgreed: body.notifyTermsAgreed !== undefined ? Boolean(body.notifyTermsAgreed) : current.notifyTermsAgreed,
      notifyStatusChange: body.notifyStatusChange !== undefined ? Boolean(body.notifyStatusChange) : current.notifyStatusChange,
      notifyPartner: body.notifyPartner !== undefined ? Boolean(body.notifyPartner) : current.notifyPartner,
    },
    env
  );

  return new Response(
    JSON.stringify({
      ok: true,
      config: { ...saved, botToken: maskSecret(saved.botToken) },
      message: '✅ Telegram 机器人设置已保存！',
    }),
    { status: 200, headers: HEADERS }
  );
}
