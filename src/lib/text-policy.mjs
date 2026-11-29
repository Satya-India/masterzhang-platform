// Count Unicode code points everywhere, including emoji. Never silently trim an input.
export const INPUT_CHARACTER_LIMIT = 900;
export const OUTPUT_CHARACTER_LIMIT = 1200;
export const REQUEST_BYTE_LIMIT = 16384;
export const characterCount = value => Array.from(String(value ?? '')).length;
export const takeCharacters = (value, limit) => Array.from(String(value ?? '')).slice(0, limit).join('');

export function inputLimitMessage(locale = 'en') {
  return ({ zh: '请将问题控制在 900 字以内，再发送。', sw: 'Tafadhali fupisha ujumbe hadi herufi 900 kabla ya kutuma.',
    es: 'Acorta tu mensaje a 900 caracteres antes de enviarlo.', fr: 'Merci de limiter votre message à 900 caractères.',
    pt: 'Reduza a mensagem para 900 caracteres antes de enviar.', de: 'Bitte kürzen Sie Ihre Nachricht auf 900 Zeichen.',
    it: 'Riduci il messaggio a 900 caratteri prima di inviarlo.', ru: 'Сократите сообщение до 900 символов.',
    ar: 'يرجى اختصار رسالتك إلى 900 حرف قبل الإرسال.' })[locale]
    || 'Please shorten your message to 900 characters before sending.';
}

export function validateInput(value, locale = 'en') {
  if (typeof value !== 'string' || !value.trim()) return locale === 'zh' ? '请输入您的问题。' : 'Please enter your question.';
  return characterCount(value) > INPUT_CHARACTER_LIMIT ? inputLimitMessage(locale) : null;
}

export async function readBoundedBody(request, maxBytes = REQUEST_BYTE_LIMIT) {
  if (Number(request.headers.get('Content-Length')) > maxBytes) throw new RangeError('Payload too large');
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new RangeError('Payload too large');
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } finally { reader.releaseLock(); }
}

// Keep complete sentences/lines: a hard substring could corrupt a price, URL or calculation.
export function fitCompleteText(value, limit, locale = 'en') {
  const text = String(value ?? '').trim();
  if (characterCount(text) <= limit) return text;
  const note = ({ zh: '更多细节请联系团队。', sw: 'Wasiliana na timu kwa maelezo zaidi.' })[locale]
    || 'Contact the team for the full details.';
  const units = text.split(/(?<=[。！？])|(?<=[.!?])\s+|\n+/u).filter(Boolean);
  const kept = [];
  for (const unit of units) {
    if (characterCount([...kept, unit, note].join('\n')) <= limit) kept.push(unit);
  }
  return characterCount(note) <= limit ? [...kept, note].join('\n') : '';
}

export function limitReply(text, { suffix = '', summary = '', locale = 'en' } = {}) {
  const tail = String(suffix).trim();
  const available = OUTPUT_CHARACTER_LIMIT - characterCount(tail) - (tail ? 2 : 0);
  // Answers (including calculations) take priority over a recap; contact details are reserved.
  let body = fitCompleteText(text, available, locale);
  if (summary && !body.includes(summary)) {
    const space = available - characterCount(body) - 2;
    if (space > 80) body += '\n\n' + fitCompleteText(summary, space, locale);
  }
  return [body, tail].filter(Boolean).join('\n\n');
}

export const RESPONSE_STYLE = `Answer the customer's actual question first in warm, natural everyday language. Usually use 1–3 short sentences and at most one useful follow-up question. Use the customer's language. Avoid stiff scripts, repeated greetings, repeated questions, jargon, excessive enthusiasm and unnecessary disclaimers. Keep each business's own role and approved facts. Never imply you are human or claim an action was completed. Aim for 500 characters or fewer; replyText must never exceed 1200 Unicode characters. Keep calculations and contact details complete. Preserve all existing security, factual and read-only rules. Return a single compact JSON object with replyText first; no markdown fence.`;
