import { characterCount, INPUT_CHARACTER_LIMIT, inputLimitMessage, validateInput } from '../lib/text-policy.mjs';
/**
 * Zero-dependency lazy-loaded NEXUS Moving & Home Services Assistant Panel.
 * Injects scoped styles lazily on first open and strictly locks UI copy & API locale
 * to the active website language ('en' or 'zh'), never mixing languages.
 */

const UI_COPY = {
  en: {
    title: 'NEXUS Moving & Home Services',
    subtitle: 'Toronto & GTA · Moving · Junk · Cleaning · Yard · Snow',
    welcome:
      "Hi there! Welcome to NEXUS Moving & Home Services in Toronto and the GTA. Whether you're planning a move, junk removal, home cleaning, yard care, or winter snow clearing, I'd be happy to help you check preliminary pricing or sort out the details. How can I help today?",
    estimator: 'Live Estimator',
    bundles: 'Moving Bundles',
    call: 'Call +1 (416) 846-3253',
    email: 'Email Dispatch',
    placeholder: 'Ask a question or share area, home size, date, stairs/elevator...',
    send: 'Send',
    thinking: 'Checking our notes & dispatch info…',
    saveBrief: 'Save Plan (.txt)',
    draftPrefix: 'Plan:',
    minimizeLabel: 'Minimize NEXUS assistant',
    fallbackErr:
      "I'm having trouble connecting right now. Please feel free to call +1 (416) 846-3253 or check the Live Estimator at /#addons.",
    noteTitle: 'NEXUS Moving & Home Services | Pre-Booking Plan (Not Submitted)',
    noteFooter: 'Next step: Confirm availability via nexusmoving.ca/#addons or call +1 (416) 846-3253.',
  },
  zh: {
    title: '嘉禾 NEXUS 搬家与家居服务顾问',
    subtitle: '多伦多 & GTA · 搬家 · 清运 · 清洁 · 庭院 · 铲雪',
    welcome:
      '您好！欢迎来到嘉禾 NEXUS 搬家与家居服务。无论您想预约搬家搬运、杂物与商业箱清运、居家清洁、庭院整理，还是冬季铲雪，我都很乐意为您提供清晰、贴心的说明与参考信息。请问今天有什么可以帮您的呢？',
    estimator: '在线估算器',
    bundles: '套餐组合',
    call: '致电 (416) 846-3253',
    email: '邮件联系',
    placeholder: '欢迎提问，或填写区域、房型/方量、日期、楼梯/电梯情况…',
    send: '发送',
    thinking: '正在为您核对服务说明与参考信息…',
    saveBrief: '保存清单 (.txt)',
    draftPrefix: '清单：',
    minimizeLabel: '收起 NEXUS 顾问',
    fallbackErr: '抱歉，顾问连接暂时有点波动，欢迎随时致电 +1 (416) 846-3253 或前往 /zh/#addons 使用在线估算器。',
    noteTitle: '嘉禾 NEXUS 搬家与家居服务 | 预约前服务清单（尚未提交订单）',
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
  opts: {
    locale?: string;
    onMinimize?: () => void;
    onReopenReady?: (fn: () => void) => void;
    onLocaleControllerReady?: (fn: (nextLocale: string) => void) => void;
  }
) {
  injectPanelStyles();
  let lang: 'en' | 'zh' = opts.locale === 'zh' ? 'zh' : 'en';
  let copy = UI_COPY[lang];
  let loading = false;
  let pending: { text: string; requestId: string } | undefined;
  let draft: Record<string, string> = {};
  let remainingMessages = 5;
  let limitReached = false;
  let hasUserMessages = false;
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
  const titleEl = el('div', 'nxm-title', copy.title);
  const subEl = el('div', 'nxm-sub', copy.subtitle);
  titleWrap.append(titleEl, subEl);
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
  const estimatorLink = mkLink(copy.estimator, lang === 'zh' ? '/zh/#addons' : '/#addons', 'nxm-chip est', false, 'rfq');
  const bundlesLink = mkLink(copy.bundles, lang === 'zh' ? '/zh/#bundles' : '/#bundles', 'nxm-chip');
  const callLink = mkLink(copy.call, 'tel:+14168463253', 'nxm-chip call', false, 'phone');
  const emailLink = mkLink(copy.email, 'mailto:hello@nexusmovers.ca', 'nxm-chip', false, 'email');
  bar.append(estimatorLink, bundlesLink, callLink, emailLink);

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
    if (mine) hasUserMessages = true;
    const bubble = el('div', `nxm-msg ${mine ? 'mine' : 'bot'}`, text);
    stream.append(bubble);
    stream.scrollTop = stream.scrollHeight;
    return bubble;
  }

  const welcomeBubble = addMessage(copy.welcome, false);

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

  function applyLocale(nextLocale: string) {
    const normalized: 'en' | 'zh' = nextLocale === 'zh' ? 'zh' : 'en';
    if (normalized === lang) return;
    lang = normalized;
    copy = UI_COPY[lang];
    const pagePrefix = lang === 'zh' ? '/zh' : '';
    aside.setAttribute('aria-label', copy.title);
    titleEl.textContent = copy.title;
    subEl.textContent = copy.subtitle;
    closeBtn.setAttribute('aria-label', copy.minimizeLabel);
    estimatorLink.textContent = copy.estimator;
    estimatorLink.href = `${pagePrefix}/#addons`;
    bundlesLink.textContent = copy.bundles;
    bundlesLink.href = `${pagePrefix}/#bundles`;
    callLink.textContent = copy.call;
    emailLink.textContent = copy.email;
    downloadBtn.textContent = copy.saveBrief;
    input.placeholder = copy.placeholder;
    input.setAttribute('aria-label', copy.title);
    sendBtn.textContent = copy.send;
    if (!hasUserMessages) {
      welcomeBubble.textContent = copy.welcome;
    }
    const draftParts = [draft.serviceType, draft.homeOrLoadSize, draft.postalArea, draft.targetDate].filter(Boolean);
    if (draftParts.length) {
      draftText.textContent = `${copy.draftPrefix} ${draftParts.join(' · ')}`;
    }
    updateCharacterStatus();
  }

  opts.onLocaleControllerReady?.(applyLocale);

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
    const activeLang = lang;
    const activeCopy = UI_COPY[activeLang];
    const retry = pending?.text === text;
    const requestId = retry ? pending!.requestId : crypto.randomUUID();
    pending = { text, requestId };
    input.value = '';
    updateCharacterStatus();
    if (!retry) addMessage(text, true);
    loading = true;
    sendBtn.disabled = true;
    const statusPill = el('div', 'text-xs', activeCopy.thinking);
    statusPill.style.color = '#64748b';
    stream.append(statusPill);
    stream.scrollTop = stream.scrollHeight;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locale: activeLang,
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
      addMessage(data.replyText || data.adaptiveFollow || data.error || activeCopy.fallbackErr, false);
    } catch {
      if (!input.value) input.value = text;
      statusPill.remove();
      addMessage(activeCopy.fallbackErr, false);
    } finally {
      loading = false;
      updateCharacterStatus();
    }
  };

  aside.append(header, bar, stream, draftSummary, form, characterStatus);
  root.replaceChildren(aside);
}
