/**
 * POST /api/telegram/webhook
 * --------------------------
 * Complete Telegram Bot Control Center for Nexus Moving & Home Services
 * Controls the website, dispatches drivers, and queries operations directly from Telegram!
 *
 * Supported Commands:
 *   /menu, /control       → Interactive Control Center & quick actions
 *   /jobs, /orders        → Lists latest active orders with 1-tap dispatch & stage buttons
 *   /find <keyword>       → Searches orders by customer name, phone, address, or order ID
 *   /stats, /today        → Shows operational summary, order stage counts & revenue ($CAD)
 *   /teams, /fleet        → Lists fleet teams (001 Zhang, 002 Li, 003 Wang)
 *   /admin, /link         → Quick links to Smart Admin, Boss Workbench, and Payments
 *   /help, /start, /id    → Help guide & current Chat ID
 *
 * Supported Inline Button Callbacks:
 *   st:{jobId}:{stageIdx} or stage:{jobId}:{stageIdx} → Updates order status stage (0..6)
 *   tm:{jobId}:{teamId}   or assign:{jobId}:{teamId}  → Assigns team 001 / 002 / 003
 *   act:jobs, act:stats, act:teams, act:menu          → Interactive menu actions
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
  getTrackingStageIndex,
  type JobRecord,
} from '@/lib/jobs';
import {
  getTelegramConfig,
  saveTelegramConfig,
  sendTelegramMessage,
  formatJobTelegramMessage,
  buildJobTelegramKeyboard,
  timingSafeEqualStr,
} from '@/lib/admin';
import { getEnv } from '@/lib/cf-env';

function buildMenuKeyboard(origin: string) {
  return {
    inline_keyboard: [
      [
        { text: '📋 查询最新订单', callback_data: 'act:jobs' },
        { text: '📊 运营数据统计', callback_data: 'act:stats' },
      ],
      [
        { text: '🚚 查看车队与司机', callback_data: 'act:teams' },
        { text: '🔍 搜索订单指南', callback_data: 'act:search_hint' },
      ],
      [
        { text: '🖥 智能调度后台', url: `${origin}/admin/dispatch` },
        { text: '👔 老板业务工作台', url: `${origin}/admin/workbench` },
      ],
      [
        { text: '💳 预付款与查账', url: `${origin}/payment` },
        { text: '🌐 访问官方网站', url: `${origin}/` },
      ],
    ],
  };
}

function buildStatsText(jobs: JobRecord[]) {
  const total = jobs.length;
  const pending = jobs.filter((j) => getTrackingStageIndex(j) < 2).length;
  const confirmed = jobs.filter((j) => {
    const s = getTrackingStageIndex(j);
    return s === 2 || s === 3;
  }).length;
  const inProgress = jobs.filter((j) => {
    const s = getTrackingStageIndex(j);
    return s === 4 || s === 5;
  }).length;
  const completed = jobs.filter((j) => getTrackingStageIndex(j) >= 6).length;
  const totalRev = jobs.reduce((sum, j) => sum + (typeof j.estimate === 'number' ? j.estimate : 0), 0);

  return [
    `<b>📊 NEXUS 运营数据与业务概况</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `📦 <b>总记录订单</b>：${total} 笔`,
    `⏳ <b>待确认 / 新咨询</b>：${pending} 笔`,
    `📅 <b>已确认 / 已排期</b>：${confirmed} 笔`,
    `🚚 <b>运输中 / 进行中</b>：${inProgress} 笔`,
    `✅ <b>已顺利完成</b>：${completed} 笔`,
    `💰 <b>预估业务总额</b>：<b>$${totalRev.toLocaleString()} CAD</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💡 <i>发送 <code>/jobs</code> 可直接在群内指派团队或推进订单！</i>`,
  ].join('\n');
}

function buildTeamsText(origin: string) {
  return [
    `<b>🚚 NEXUS 服务车队与司机配置</b>`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `<b>1️⃣ 张师傅团队 · 001 (Master Zhang)</b>`,
    `• 车型：厢式货车 (Box Truck)`,
    `• 覆盖：GTA 西区 / Markham / Richmond Hill`,
    `• 专长：整屋搬家、立式钢琴与贵重实木家具`,
    `• 专属页：<a href="${origin}/team/001">点击查看档案与评价</a>`,
    ``,
    `<b>2️⃣ 李师傅团队 · 002 (Master Li)</b>`,
    `• 车型：大型皮卡 + 封闭式拖斗 (Pickup & Trailer)`,
    `• 覆盖：GTA 东区 / Scarborough / Pickering`,
    `• 专长：房屋清理、杂物清运、庭院打理与冬季铲雪`,
    `• 专属页：<a href="${origin}/team/002">点击查看档案与评价</a>`,
    ``,
    `<b>3️⃣ 王师傅团队 · 003 (Master Wang)</b>`,
    `• 车型：货运高顶面包车 (High-Roof Cargo Van)`,
    `• 覆盖：GTA 中区 / North York / Downtown`,
    `• 专长：单件大件快运、学生公寓搬运、商场提货`,
  ].join('\n');
}

export async function POST({ request, url, locals }: APIContext) {
  const env = getEnv(locals);
  const webhookSecret = String(env?.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (webhookSecret) {
    const supplied = request.headers.get('x-telegram-bot-api-secret-token')?.trim() || '';
    if (!supplied || !timingSafeEqualStr(supplied, webhookSecret)) {
      return new Response('Unauthorized', { status: 401 });
    }
  }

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

  const allowedChatIds = new Set(
    String(cfg.chatId || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (allowedChatIds.size === 0) {
    return new Response('OK', { status: 200 });
  }

  const origin = url.origin || 'https://nexusmoving.ca';

  // 1. Handle Inline Button Callback Queries
  if (update.callback_query) {
    const cb = update.callback_query;
    const data = String(cb.data || '');
    const chatId = String(cb.message?.chat?.id || '').trim();
    if (!chatId || !allowedChatIds.has(chatId)) {
      return new Response('OK', { status: 200 });
    }
    const messageId = cb.message?.message_id;

    try {
      if (data.startsWith('st:') || data.startsWith('stage:')) {
        const parts = data.split(':');
        const jobId = parts[1];
        const stageIdx = Number(parts[2]);
        const job = await getJobByTrackToken(kv, jobId);

        if (job && !Number.isNaN(stageIdx)) {
          const updated = await updateJobAdmin(kv, job, { stageIndex: stageIdx });
          const stageDef = STAGE_DEFINITIONS[stageIdx] || STAGE_DEFINITIONS[0];

          await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              callback_query_id: cb.id,
              text: `✅ 订单 ${updated.jobId} 已更新为：${stageDef.code} ${stageDef.zh}`,
            }),
          });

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
      } else if (data.startsWith('tm:') || data.startsWith('assign:')) {
        const parts = data.split(':');
        const jobId = parts[1];
        const teamId = parts[2];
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
      } else if (data === 'act:jobs') {
        await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callback_query_id: cb.id, text: '📋 正在获取最新订单列表…' }),
        });
        const jobs = await listJobs(kv);
        const recent = jobs.slice(0, 3);
        if (recent.length === 0) {
          await sendTelegramMessage(cfg.botToken, chatId, '📭 目前暂无预约订单。');
        } else {
          for (const j of recent) {
            const card = formatJobTelegramMessage(j, `📋 订单查询 · #${j.jobId}`, origin);
            await sendTelegramMessage(cfg.botToken, chatId, card, buildJobTelegramKeyboard(j, origin));
          }
        }
      } else if (data === 'act:stats') {
        await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callback_query_id: cb.id }),
        });
        const jobs = await listJobs(kv);
        await sendTelegramMessage(cfg.botToken, chatId, buildStatsText(jobs), {
          inline_keyboard: [[{ text: '📋 查看具体订单', callback_data: 'act:jobs' }]],
        });
      } else if (data === 'act:teams') {
        await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ callback_query_id: cb.id }),
        });
        await sendTelegramMessage(cfg.botToken, chatId, buildTeamsText(origin), {
          inline_keyboard: [
            [
              { text: '⭐ 张师傅 (001) 专页', url: `${origin}/team/001` },
              { text: '⭐ 李师傅 (002) 专页', url: `${origin}/team/002` },
            ],
          ],
        });
      } else if (data === 'act:search_hint') {
        await fetch(`https://api.telegram.org/bot${cfg.botToken}/answerCallbackQuery`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            callback_query_id: cb.id,
            text: '💡 请在聊天框直接输入 /find 手机号或单号，例如：/find 416',
            show_alert: true,
          }),
        });
      }
    } catch {
      // ignore webhook callback errors
    }

    return new Response('OK', { status: 200 });
  }

  // 2. Handle Text Commands & Natural Language Messages
  const msg = update.message || update.edited_message;
  if (msg && msg.text && msg.chat?.id) {
    const incomingChatId = String(msg.chat.id);
    const rawText = String(msg.text).trim();
    const isPrivate = msg.chat?.type === 'private';
    const isMentioned = rawText.includes('@NexusMoving_bot');
    const isReplyToBot = msg.reply_to_message?.from?.id === 9239104484;

    // Strip bot mention if in a group (e.g., /jobs@NexusMoving_bot -> /jobs)
    const text = rawText.replace(/@NexusMoving_bot/i, '').trim();
    const lower = text.toLowerCase().trim();
    const clean = lower.replace(/^\//, '').trim();

    // Fail-closed: only respond to pre-configured authorized owner/dispatch chats
    if (!allowedChatIds.has(incomingChatId)) {
      return new Response('OK', { status: 200 });
    }

    const isMenuCmd =
      clean === 'menu' ||
      clean === 'start' ||
      clean === 'control' ||
      clean === 'main' ||
      lower.includes('菜单') ||
      lower.includes('中控');

    const isJobsCmd =
      clean === 'jobs' ||
      clean === 'orders' ||
      clean.startsWith('jobs ') ||
      clean.startsWith('orders ') ||
      lower.includes('查单') ||
      lower.includes('订单') ||
      lower.includes('派单');

    const isFindCmd =
      clean.startsWith('find') ||
      clean.startsWith('search') ||
      lower.startsWith('搜索') ||
      lower.startsWith('搜 ');

    const isStatsCmd =
      clean === 'stats' ||
      clean === 'today' ||
      lower.includes('统计') ||
      lower.includes('营业额') ||
      lower.includes('业绩');

    const isTeamsCmd =
      clean === 'teams' ||
      clean === 'fleet' ||
      clean === 'drivers' ||
      lower.includes('车队') ||
      lower.includes('司机');

    const isAdminCmd =
      clean === 'admin' ||
      clean === 'link' ||
      clean === 'workbench' ||
      lower.includes('后台') ||
      lower.includes('工作台');

    const isHelpCmd =
      clean === 'help' ||
      clean === 'id' ||
      lower.includes('帮助') ||
      lower.includes('指南');

    if (isMenuCmd) {
      const reply = [
        `<b>🎛 NEXUS · 搬家与家居服务平台调度中控</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `👥 <b>当前会话</b>：<code>${incomingChatId}</code>`,
        `🌐 <b>在线站点</b>：<a href="${origin}">nexusmoving.ca</a>`,
        ``,
        `⚡ 您可以在此直接调取订单、派单给司机、推进状态或查询运营数据：`,
      ].join('\n');

      await sendTelegramMessage(cfg.botToken, incomingChatId, reply, buildMenuKeyboard(origin));
    } else if (isJobsCmd) {
      const jobs = await listJobs(kv);
      if (jobs.length === 0) {
        await sendTelegramMessage(
          cfg.botToken,
          incomingChatId,
          '📭 目前暂无预约订单。\n\n当有客户在网站下单时，系统会自动实时推送订单卡片到这里！'
        );
      } else {
        const recent = jobs.slice(0, 5);
        await sendTelegramMessage(
          cfg.botToken,
          incomingChatId,
          `<b>📋 最近 ${recent.length} 笔预约订单（可直接点击下方按钮进行派单与调度）：</b>`
        );
        for (const j of recent) {
          const card = formatJobTelegramMessage(j, `📋 订单 · #${j.jobId}`, origin);
          await sendTelegramMessage(cfg.botToken, incomingChatId, card, buildJobTelegramKeyboard(j, origin));
        }
      }
    } else if (isFindCmd) {
      const query = text.replace(/^(?:\/)?(?:find|search|搜索|搜)\s*/i, '').trim().toLowerCase();

      if (!query) {
        const hint = [
          `<b>🔍 搜索订单指南</b>`,
          `━━━━━━━━━━━━━━━━━━━━`,
          `请在指令后加上关键词进行查询，支持：`,
          `• <b>按手机号</b>：<code>/find 416</code>`,
          `• <b>按客户姓名</b>：<code>/find 王</code> 或 <code>/find Alex</code>`,
          `• <b>按服务地址</b>：<code>/find Markham</code> 或 <code>/find Bay</code>`,
          `• <b>按订单号</b>：<code>/find ZM-1026</code>`,
        ].join('\n');
        await sendTelegramMessage(cfg.botToken, incomingChatId, hint);
      } else {
        const jobs = await listJobs(kv);
        const matches = jobs.filter((j) => {
          const hay = `${j.jobId} ${j.customerName} ${j.customerPhone} ${j.customerEmail} ${j.serviceAddress} ${j.notes}`.toLowerCase();
          return hay.includes(query);
        });

        if (matches.length === 0) {
          await sendTelegramMessage(
            cfg.botToken,
            incomingChatId,
            `🔍 未找到包含关键词 <code>${query}</code> 的订单记录。`
          );
        } else {
          const topMatches = matches.slice(0, 4);
          await sendTelegramMessage(
            cfg.botToken,
            incomingChatId,
            `🎯 找到 <b>${matches.length}</b> 笔匹配订单（显示前 ${topMatches.length} 笔）：`
          );
          for (const j of topMatches) {
            const card = formatJobTelegramMessage(j, `🔍 搜索结果 · #${j.jobId}`, origin);
            await sendTelegramMessage(cfg.botToken, incomingChatId, card, buildJobTelegramKeyboard(j, origin));
          }
        }
      }
    } else if (isStatsCmd) {
      const jobs = await listJobs(kv);
      await sendTelegramMessage(cfg.botToken, incomingChatId, buildStatsText(jobs), {
        inline_keyboard: [[{ text: '📋 查看最新订单列表', callback_data: 'act:jobs' }]],
      });
    } else if (isTeamsCmd) {
      await sendTelegramMessage(cfg.botToken, incomingChatId, buildTeamsText(origin), {
        inline_keyboard: [
          [
            { text: '⭐ 张师傅 (001) 专页', url: `${origin}/team/001` },
            { text: '⭐ 李师傅 (002) 专页', url: `${origin}/team/002` },
          ],
        ],
      });
    } else if (isAdminCmd) {
      const reply = [
        `<b>🖥 NEXUS 平台管理控制入口</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `点击下方按钮可直接跳转进入对应后台：`,
      ].join('\n');

      await sendTelegramMessage(cfg.botToken, incomingChatId, reply, {
        inline_keyboard: [
          [{ text: '🖥 智能调度后台 (Dispatch Center)', url: `${origin}/admin/dispatch` }],
          [{ text: '👔 老板 ChatGPT 业务工作台', url: `${origin}/admin/workbench` }],
          [{ text: '💳 预付款与核算中心', url: `${origin}/payment` }],
          [{ text: '🌐 访问 Nexus Moving 首页', url: `${origin}/` }],
        ],
      });
    } else if (isHelpCmd) {
      const reply = [
        `<b>🤖 NEXUS 调度机器人指令列表</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `🆔 <b>当前聊天 ID</b>：<code>${incomingChatId}</code>`,
        ``,
        `<b>📌 常用控制指令：</b>`,
        `• <code>/menu</code> 或 <b>菜单</b> — 打开调度中控面板`,
        `• <code>/jobs</code> 或 <b>查单</b> — 查看最新订单并派车/改状态`,
        `• <code>/find 关键词</code> — 搜手机、姓名、地址或单号`,
        `• <code>/stats</code> 或 <b>统计</b> — 查看今日业务与营业额数据`,
        `• <code>/teams</code> 或 <b>车队</b> — 查看车队信息与司机`,
        `• <code>/admin</code> 或 <b>后台</b> — 管理后台快速入口`,
        `• <code>/id</code> — 查看当前群聊或对话 ID`,
      ].join('\n');

      await sendTelegramMessage(cfg.botToken, incomingChatId, reply, buildMenuKeyboard(origin));
    } else if (isPrivate || isMentioned || isReplyToBot) {
      // Friendly Fallback: Always respond in private chat or when addressed in groups!
      const reply = [
        `<b>🤖 NEXUS · 智能调度机器人</b>`,
        `━━━━━━━━━━━━━━━━━━━━`,
        `您好！请直接点击下方功能按钮，或输入以下快捷指令：`,
        `• 发送 <code>/jobs</code> 或 <b>查单</b> — 查看最新订单并派车/推进状态`,
        `• 发送 <code>/stats</code> 或 <b>统计</b> — 查看今日业务与营业额数据`,
        `• 发送 <code>/teams</code> 或 <b>车队</b> — 查看车队信息与司机专页`,
        `• 发送 <code>/find 关键词</code> — 搜手机、姓名、地址或单号`,
      ].join('\n');

      await sendTelegramMessage(cfg.botToken, incomingChatId, reply, buildMenuKeyboard(origin));
    }
  }

  return new Response('OK', { status: 200 });
}
