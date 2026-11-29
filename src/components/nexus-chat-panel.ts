import { characterCount, INPUT_CHARACTER_LIMIT, inputLimitMessage, validateInput } from '../lib/text-policy.mjs';
/**
 * Zero-dependency lazy-loaded NEXUS Moving & Home Services Assistant Panel.
 * Injects scoped styles lazily on first open so both BossLiveSync upstream HTML and local Astro
 * pages render cleanly without any Tailwind CSS dependency or pre-interaction overhead.
 */

const UI_COPY = {
  en: {
    title: 'NEXUS Moving & Home Services',
    subtitle: 'GTA Dispatch · Est. Estimates · Moving / Cleaning / Junk / Snow',
    welcome:
      'Hi! Planning a move, cleaning or junk removal? Tell me what you need, and I can help with the details.',
    estimator: 'Live Estimator',
    bundles: 'Moving Bundles',
    call: 'Call +1 (416) 846-3253',
    email: 'Email Dispatch',
    placeholder: 'Service, rooms/size, postal area, stairs/elevator...',
    send: 'Send',
    thinking: 'Checking rates & dispatch rules…',
    saveBrief: 'Save Plan (.txt)',
    draftPrefix: 'Plan:',
    minimizeLabel: 'Minimize NEXUS assistant',
    fallbackErr:
      'Assistant is temporarily unavailable. Call +1 (416) 846-3253 or use the Live Estimator at /#addons.',
    noteTitle: 'NEXUS Moving & Home Services | Pre-Booking Plan (Not Submitted)',
    noteFooter: 'Next step: Confirm availability via nexusmoving.ca/#addons or call +1 (416) 846-3253.',
  },
  zh: {
    title: 'NEXUS 搬家与家居服务顾问',
    subtitle: '大多伦多 GTA 调度 · 搬家 / 退租保洁 / 垃圾清运 / 除雪',
    welcome:
      '您好！需要搬家、保洁或垃圾清运吗？告诉我您的安排，我可以帮您了解费用、整理需求。',
    estimator: '在线估算器',
    bundles: '套餐组合',
    call: '致电 (416) 846-3253',
    email: '邮件联系',
    placeholder: '服务类型、户型/方量、邮编或区域、电梯/楼梯...',
    send: '发送',
    thinking: '正在查询服务与调度规则…',
    saveBrief: '保存清单 (.txt)',
    draftPrefix: '清单：',
    minimizeLabel: '收起 NEXUS 顾问',
    fallbackErr: '智能顾问暂时不可用，请直接致电 +1 (416) 846-3253 或使用 /zh/#addons 在线估算器。',
    noteTitle: 'NEXUS Moving & Home Services | 预约前服务清单（尚未提交订单）',
    noteFooter: '下一步：前往 nexusmoving.ca/zh/#addons 提交估算，或致电 +1 (416) 846-3253。',
  },
} as const;

const SCOPED_CSS = `
.nxm-aside{position:fixed;bottom:16px;left:12px;right:12px;z-index:70;border-radius:16px;border:1px solid #334155;background:#fff;color:#0f172a;box-shadow:0 24px 48px rgba(0,0,0,.28);overflow:hidden;font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-sizing:border-box}
.nxm-aside *{box-sizing:border-box}
@media(min-width:640px){.nxm-aside{left:auto;right:24px;width:408px}}
.nxm-head{background:#0b1120;color:#fff;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #f47614}
.nxm-title{font-weight:700;font-size:14px;color:#fff}
.nxm-sub{font-size:11px;color:#fcd34d}
.nxm-hright{display:flex;align-items:center;gap:8px}
.nxm-badge{font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.15);color:#fde68a;font-weight:700}
.nxm-close{font-size:12px;padding:4px 9px;border-radius:6px;background:rgba(255,255,255,.12);color:#fff;border:0;cursor:pointer}
.nxm-bar{padding:8px 12px;background:#f8fafc;border-bottom:1px solid #e2e8f0;display:flex;flex-wrap:wrap;gap:6px;font-size:11px}
.nxm-chip{padding:4px 8px;border-radius:999px;background:#fff;border:1px solid #cbd5e1;font-weight:600;color:#334155;text-decoration:none}
.nxm-chip.est{background:#fffbeb;border-color:#fcd34d;color:#78350f}
.nxm-chip.call{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}
.nxm-stream{height:280px;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:#f8fafc}
.nxm-msg{padding:10px 12px;border-radius:12px;max-width:92%;white-space:pre-wrap;line-height:1.45;font-size:13.5px}
.nxm-msg.bot{background:#fff;border:1px solid #e2e8f0;color:#0f172a;align-self:flex-start}
.nxm-msg.mine{background:#0b1120;color:#fff;align-self:flex-end}
.nxm-draft{padding:6px 12px;background:#fffbeb;border-top:1px solid #fde68a;font-size:11px;color:#1e293b;display:flex;align-items:center;justify-content:space-between;gap:8px}
.nxm-draft.hidden{display:none}
.nxm-draft-btn{flex-shrink:0;padding:3px 8px;border-radius:6px;background:#fff;border:1px solid #f59e0b;font-weight:600;color:#78350f;cursor:pointer;font-size:11px}
.nxm-form{padding:10px;border-top:1px solid #e2e8f0;display:flex;gap:8px;background:#fff}
.nxm-input{flex:1;min-width:0;border-radius:8px;border:1px solid #cbd5e1;padding:8px 10px;font-size:13.5px;color:#0f172a;background:#fff}
.nxm-send{border-radius:8px;background:#f47614;padding:8px 14px;font-size:13.5px;font-weight:600;color:#fff;border:0;cursor:pointer}
.nxm-send:disabled,.nxm-input:disabled{opacity:.5;cursor:not-allowed}
`;

function injectPanelStyles() {
  if (document.getElementById('nxm-panel-css')) return;
  const st = document.createElement('style');
  st.id = 'nxm-panel-css';
  st.textContent = SCOPED_CSS;
  document.head.appendChild(st);
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountNexusChatPanel(
  root: HTMLElement,
  opts: { locale?: string; onMinimize?: () => void; onReopenReady?: (fn: () => void) => void }
) {
  injectPanelStyles();
  const lang: 'en' | 'zh' = opts.locale === 'zh' ? 'zh' : 'en';
  const copy = UI_COPY[lang];
  let loading = false;
  let pending: { text: string; requestId: string } | undefined;
  let draft: Record<string, string> = {};
  let remainingMessages = 5;
  let limitReached = false;
  try {
    const saved = JSON.parse(localStorage.getItem('nxm_chat_state_v1') || '{}');
    if (!saved.exp || Date.now() < saved.exp) {
      if (typeof saved.remainingMessages === 'number') remainingMessages = saved.remainingMessages;
      if (typeof saved.limitReached === 'boolean') limitReached = saved.limitReached;
    }
  } catch {}

  const aside = el('aside', 'nxm-aside');
  aside.setAttribute('aria-label', copy.title);

  const header = el('div', 'nxm-head');
  const titleWrap = el('div');
  titleWrap.append(el('div', 'nxm-title', copy.title), el('div', 'nxm-sub', copy.subtitle));
  const closeBtn = el('button', 'nxm-close', '✕');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', copy.minimizeLabel);
  closeBtn.onclick = () => {
    aside.hidden = true;
    opts.onMinimize?.();
  };
  opts.onReopenReady?.(() => {
    aside.hidden = false;
  });
  const counterBadge = el('span', 'nxm-badge', `${remainingMessages}/5`);
  const headerRight = el('div', 'nxm-hright');
  headerRight.append(counterBadge, closeBtn);
  header.append(titleWrap, headerRight);

  const bar = el('div', 'nxm-bar');
  const pagePrefix = lang === 'zh' ? '/zh' : '';
  const mkLink = (label: string, href: string, cls: string, ext = false, trackChan = '') => {
    const a = el('a', cls, label);
    a.href = href;
    if (ext) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    if (trackChan) {
      a.onclick = () => {
        fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'handover-click', locale: lang, channel: trackChan }),
          keepalive: true,
        }).catch(() => {});
      };
    }
    return a;
  };
  bar.append(
    mkLink(copy.estimator, `${pagePrefix}/#addons`, 'nxm-chip est', false, 'rfq'),
    mkLink(copy.bundles, `${pagePrefix}/#bundles`, 'nxm-chip'),
    mkLink(copy.call, 'tel:+14168463253', 'nxm-chip call', false, 'phone'),
    mkLink(copy.email, 'mailto:hello@nexusmovers.ca', 'nxm-chip', false, 'email')
  );

  const stream = el('div', 'nxm-stream');
  const draftSummary = el('div', 'nxm-draft hidden');
  const draftText = el('span', 'truncate');
  const downloadBtn = el('button', 'nxm-draft-btn', copy.saveBrief);
  downloadBtn.type = 'button';
  downloadBtn.onclick = () => {
    const lines = [
      copy.noteTitle,
      ...Object.entries(draft).map(([k, v]) => `${k}: ${v}`),
      `\n${copy.noteFooter}`,
    ];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexus-moving-service-plan.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  draftSummary.append(draftText, downloadBtn);

  function addMessage(text: string, mine: boolean) {
    const bubble = el('div', `nxm-msg ${mine ? 'mine' : 'bot'}`, text);
    stream.append(bubble);
    stream.scrollTop = stream.scrollHeight;
  }

  addMessage(copy.welcome, false);

  const form = el('form', 'nxm-form');
  const input = el('input', 'nxm-input');
  input.type = 'text';
  input.placeholder = copy.placeholder;
  input.setAttribute('aria-label', copy.title);
  const sendBtn = el('button', 'nxm-send', copy.send);
  sendBtn.type = 'submit';
  input.disabled = limitReached;
  sendBtn.disabled = limitReached;
  form.append(input, sendBtn);
  const characterStatus = el('div', '', '0/900');
  characterStatus.style.cssText = 'padding:2px 12px 6px;font-size:11px;color:#64748b';
  characterStatus.setAttribute('aria-live', 'polite');
  function updateCharacterStatus() {
    const count = characterCount(input.value);
    characterStatus.textContent = count > INPUT_CHARACTER_LIMIT
      ? `${count}/900 — ${inputLimitMessage(lang)}` : `${count}/900`;
    characterStatus.style.color = count > INPUT_CHARACTER_LIMIT ? '#b91c1c' : '#64748b';
    sendBtn.disabled = loading || limitReached || count > INPUT_CHARACTER_LIMIT;
  }
  input.addEventListener('input', updateCharacterStatus);

  function syncSessionUi(rem: number, reached: boolean) {
    remainingMessages = reached ? 0 : rem;
    limitReached = reached;
    counterBadge.textContent = `${remainingMessages}/5`;
    input.disabled = reached;
    sendBtn.disabled = loading || reached;
    try {
      localStorage.setItem('nxm_chat_state_v1', JSON.stringify({ remainingMessages, limitReached, exp: Date.now() + 12 * 3600 * 1000 }));
    } catch {}
  }

  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel('nxm_chat_sync');
    ch.onmessage = (ev) => {
      if (typeof ev.data?.remainingMessages === 'number') {
        syncSessionUi(ev.data.remainingMessages, Boolean(ev.data.limitReached));
      }
    };
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || loading || limitReached) return;
    if (validateInput(input.value, lang)) { updateCharacterStatus(); return; }
    const retry = pending?.text === text;
    const requestId = retry ? pending!.requestId : crypto.randomUUID();
    pending = { text, requestId };
    input.value = '';
    updateCharacterStatus();
    if (!retry) addMessage(text, true);
    loading = true;
    sendBtn.disabled = true;
    const statusPill = el('div', 'text-xs', copy.thinking);
    statusPill.style.color = '#64748b';
    stream.append(statusPill);
    stream.scrollTop = stream.scrollHeight;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale: lang,
          message: text,
          requestId,
          draft,
        }),
      });
      const data = (await res.json()) as any;
      const reached = Boolean(data.sessionLimitReached || data.limitReached);
      const retryable = !reached && (res.status === 429 || res.status >= 500 || data.reason === 'REQUEST_IN_PROGRESS');
      if (!retryable) pending = undefined;
      if (retryable && !input.value) input.value = text;
      const nextRem = (res.ok || reached) && typeof data.remainingMessages === 'number'
        ? data.remainingMessages : remainingMessages;
      syncSessionUi(nextRem, reached);
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('nxm_chat_sync');
        ch.postMessage({ remainingMessages: reached ? 0 : nextRem, limitReached: reached });
        ch.close();
      }
      if (data.conversationState?.draft) {
        draft = data.conversationState.draft;
      } else if (data.fields && typeof data.fields === 'object') {
        draft = { ...draft, ...data.fields };
      }
      const draftParts = [draft.serviceType, draft.homeOrLoadSize, draft.postalArea, draft.targetDate].filter(Boolean);
      if (draftParts.length) {
        draftText.textContent = `${copy.draftPrefix} ${draftParts.join(' · ')}`;
        draftSummary.classList.remove('hidden');
      }

      statusPill.remove();
      addMessage(data.replyText || data.adaptiveFollow || data.error || copy.fallbackErr, false);
    } catch {
      if (!input.value) input.value = text;
      statusPill.remove();
      addMessage(copy.fallbackErr, false);
    } finally {
      loading = false;
      updateCharacterStatus();
    }
  };

  aside.append(header, bar, stream, draftSummary, form, characterStatus);
  root.replaceChildren(aside);
}
