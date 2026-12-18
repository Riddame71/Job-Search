/**
 * Description HTML handling (SERVER-ONLY: uses sanitize-html).
 *
 *  - sanitizeJobHtml(): strict allowlist sanitization of untrusted source HTML,
 *    decoding double-escaped HTML (Greenhouse `content`), mapping layout
 *    containers (div/section/…) to paragraphs, fixing invalid nesting,
 *    stripping empty paragraphs and enforcing a payload size cap.
 *  - htmlToText(): readable plain text (block elements → newlines, li → "• ").
 *  - textToHtml(): plain text → safe HTML with paragraphs, real <ul>/<ol>
 *    lists, bold heading lines and linkified bare URLs.
 *
 * OWNER: normalization agent (L1b).
 */
import sanitizeHtml from 'sanitize-html';
import { decode as heDecode } from 'he';
import { classifyHeading } from './headings';

/** Max sanitized HTML length (characters ≈ bytes for typical job ads). */
export const MAX_HTML_CHARS = 60_000;
/** Max plain-text description length. */
export const MAX_TEXT_CHARS = 20_000;
/** Raw input is cut before parsing so pathological payloads cannot stall the server. */
const MAX_INPUT_CHARS = 400_000;

const ALLOWED_TAGS = [
  'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'blockquote',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'code', 'pre', 'hr',
];

/** Layout containers whose content is kept as a paragraph (keeps visual separation). */
const CONTAINER_TAGS = [
  'div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'center', 'figure',
  'figcaption', 'address', 'dl', 'dt', 'dd', 'details', 'summary', 'form', 'fieldset', 'nav', 'caption',
];

const SAFE_LINK_RE = /^(?:https?:\/\/|mailto:)/i;

function transformLink(_tagName: string, attribs: sanitizeHtml.Attributes): sanitizeHtml.Tag {
  const href = (attribs.href ?? '').trim();
  if (!SAFE_LINK_RE.test(href)) return { tagName: 'span', attribs: {} }; // dropped, text kept
  return { tagName: 'a', attribs: { href, rel: 'noopener noreferrer nofollow', target: '_blank' } };
}

const SANITIZE_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ALLOWED_TAGS,
  allowedAttributes: { a: ['href', 'rel', 'target'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  // Elements whose text content must never leak into the description.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'template', 'iframe', 'object', 'embed', 'svg', 'math', 'head', 'title', 'select', 'button'],
  transformTags: {
    ...Object.fromEntries(CONTAINER_TAGS.map((t) => [t, 'p'])),
    tfoot: 'tbody',
    a: transformLink,
  },
};

/* ------------------------------------------------------------------ */
/* Entities / escaping                                                 */
/* ------------------------------------------------------------------ */

/** Decode HTML entities (&amp; &nbsp; &#8217; …). */
export function decodeEntities(s: string): string {
  return s.indexOf('&') === -1 ? s : heDecode(s);
}

/** Escape text for safe inclusion in HTML text or attribute values. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}

const ESCAPED_TAG_RE = /&(?:amp;)?lt;\/?(?:p|div|br|ul|ol|li|h[1-6]|strong|b|em|i|u|span|a|table|tr|td|th|section|blockquote)\b/i;

/**
 * Decode HTML that was entity-escaped (once or twice), e.g. Greenhouse
 * `content`: "&lt;p&gt;Hello&lt;/p&gt;" → "<p>Hello</p>". Real HTML that only
 * mentions "&lt;" in text is left untouched.
 */
export function decodeEscapedHtml(input: string): string {
  let s = input;
  for (let i = 0; i < 2; i++) {
    if (!ESCAPED_TAG_RE.test(s)) break;
    const escaped = (s.match(/&(?:amp;)?lt;\/?[a-z]/gi) ?? []).length;
    const real = (s.match(/<\/?[a-z][a-z0-9]*[\s>/]/gi) ?? []).length;
    if (real > escaped) break;
    s = heDecode(s);
  }
  return s;
}

/** Heuristic: does this string contain HTML markup (real or escaped)? */
export function looksLikeHtml(s: string): boolean {
  return /<\/?(?:p|div|br|ul|ol|li|h[1-6]|strong|b|em|i|span|a|table|tr|td|section|font)\b[^>]*>/i.test(s) || ESCAPED_TAG_RE.test(s);
}

/** Single-line clean text for titles / company names: strips tags, decodes entities, collapses whitespace. */
export function cleanInlineText(s: string, max = 300): string {
  let t = s;
  if (t.indexOf('<') !== -1) t = t.replace(/<[^>]*>/g, ' ');
  t = decodeEntities(t).replace(/[\s\u00a0\u200b\u2028\u2029]+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).trimEnd() : t;
}

/* ------------------------------------------------------------------ */
/* Sanitization                                                        */
/* ------------------------------------------------------------------ */

const BLOCK_TAGS = new Set(['p', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'blockquote', 'pre', 'hr']);
const VOID_TAGS = new Set(['br', 'hr']);

/**
 * Make sanitized HTML structurally valid: a <p> never contains block
 * elements (container→p mapping produces `<p><ul>…</ul></p>`). Mirrors what
 * the HTML parser does: a block start implicitly closes the open <p>; stray
 * end tags are dropped; unclosed tags are closed at the end.
 * Input must be sanitize-html output (only allowlisted, lowercase tags).
 */
export function fixNesting(html: string): string {
  const out: string[] = [];
  const stack: string[] = [];
  const re = /<(\/?)([a-z][a-z0-9]*)([^>]*)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m.index > last) out.push(html.slice(last, m.index));
    last = re.lastIndex;
    const closing = m[1] === '/';
    const name = m[2];
    if (!closing) {
      if (BLOCK_TAGS.has(name)) {
        const pIdx = stack.lastIndexOf('p');
        // Only close a <p> that is not separated from us by a list item / cell / quote.
        if (pIdx !== -1 && !stack.slice(pIdx + 1).some((t) => t === 'li' || t === 'td' || t === 'th' || t === 'blockquote')) {
          while (stack.length > pIdx) out.push(`</${stack.pop()}>`);
        }
      }
      out.push(m[0]);
      if (!VOID_TAGS.has(name) && !m[3].endsWith('/')) stack.push(name);
    } else {
      const idx = stack.lastIndexOf(name);
      if (idx === -1) continue; // already closed implicitly
      while (stack.length > idx) out.push(`</${stack.pop()}>`);
    }
  }
  if (last < html.length) out.push(html.slice(last));
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}

/** Remove empty paragraphs/inline wrappers/lists and excessive line breaks. */
function tidy(html: string): string {
  let s = html.replace(/\u00a0/g, ' ');
  for (let i = 0; i < 2; i++) {
    s = s
      .replace(/<(strong|b|em|i|u|code)>\s*<\/\1>/g, '')
      .replace(/<(p|li|h[1-6]|blockquote|pre)>(?:\s|<br\s*\/?>)*<\/\1>/g, '')
      .replace(/<(ul|ol)>\s*<\/\1>/g, '');
  }
  return s
    .replace(/<p>(?:\s*<br\s*\/?>)+/g, '<p>')
    .replace(/(?:<br\s*\/?>\s*)+<\/p>/g, '</p>')
    .replace(/(?:<br\s*\/?>\s*){3,}/g, '<br><br>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Cut HTML to `max` chars at a block boundary (never inside a tag or entity), then re-balance tags. */
function clipHtml(html: string, max: number): string {
  const head = html.slice(0, max);
  const re = /<\/(?:p|li|ul|ol|h[1-6]|table|blockquote|pre)>/g;
  let cut = -1;
  let m: RegExpExecArray | null;
  while ((m = re.exec(head))) cut = m.index + m[0].length;
  let body = cut > max * 0.5 ? head.slice(0, cut) : head;
  const lt = body.lastIndexOf('<');
  if (lt > body.lastIndexOf('>')) body = body.slice(0, lt);
  body = body.replace(/&[a-z0-9#]*$/i, '');
  return `${fixNesting(body)}<p>…</p>`;
}

/** Sanitize and report whether the payload cap shortened the result. */
export function sanitizeJobHtmlWithInfo(input: string): { html: string; clipped: boolean } {
  if (!input) return { html: '', clipped: false };
  let s = input.length > MAX_INPUT_CHARS ? input.slice(0, MAX_INPUT_CHARS) : input;
  s = decodeEscapedHtml(s);
  let out = tidy(fixNesting(sanitizeHtml(s, SANITIZE_OPTIONS)));
  let clipped = input.length > MAX_INPUT_CHARS;
  if (out.length > MAX_HTML_CHARS) {
    out = tidy(clipHtml(out, MAX_HTML_CHARS));
    clipped = true;
  }
  return { html: out, clipped };
}

/**
 * Sanitize untrusted job-description HTML. Returns '' when nothing remains.
 * Output contains only allowlisted tags; links are http/https/mailto with
 * rel="noopener noreferrer nofollow" target="_blank"; no style/class/id/event attributes.
 */
export function sanitizeJobHtml(input: string): string {
  return sanitizeJobHtmlWithInfo(input).html;
}

/* ------------------------------------------------------------------ */
/* HTML → text                                                         */
/* ------------------------------------------------------------------ */

/**
 * Convert (sanitized or raw) HTML to readable plain text: paragraphs and
 * headings separated by blank lines, list items as "• item", table cells
 * separated by " | ". Entities decoded, whitespace normalized.
 */
export function htmlToText(html: string): string {
  if (!html) return '';
  let s = html;
  if (/<(?:script|style|noscript|template)\b/i.test(s)) {
    s = s.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  }
  if (s.indexOf('<pre') !== -1) {
    // Preformatted blocks are the only place where source newlines matter.
    s = s.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_m, inner: string) => `<p>${inner.replace(/\r?\n/g, '<br>')}</p>`);
  }
  s = s
    .replace(/<!--[\s\S]*?-->/g, '')
    // Source whitespace (incl. newlines between tags) is insignificant in HTML.
    .replace(/\s+/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/(?:li|tr|dt|dd)\s*>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' \u0001 ')
    .replace(/<\/?(?:p|div|h[1-6]|ul|ol|table|thead|tbody|blockquote|pre|section|article|header|footer|main|aside|hr|dl|figure)\b[^>]*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '');
  s = decodeEntities(s)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]/g, ' ');

  const lines: string[] = [];
  let pendingBullet = false;
  let blank = 0;
  for (const rawLine of s.split('\n')) {
    let line = rawLine.replace(/[ \t\f\v]+/g, ' ').trim();
    if (line.indexOf('\u0001') !== -1) {
      line = line.replace(/\s*\u0001\s*/g, ' | ').replace(/^(?:\s*\|\s*)+|(?:\s*\|\s*)+$/g, '').trim();
    }
    if (!line) {
      blank++;
      continue;
    }
    if (line === '•') {
      // "<li><p>Text</p></li>" → bullet and text on separate lines: merge.
      pendingBullet = true;
      continue;
    }
    if (pendingBullet) {
      if (!line.startsWith('• ')) line = `• ${line}`;
      pendingBullet = false;
      blank = 0;
    }
    // Paragraphs are separated by one blank line; consecutive list items are not.
    if (lines.length && blank > 0 && !(line.startsWith('• ') && lines[lines.length - 1].startsWith('• '))) {
      lines.push('');
    }
    blank = 0;
    lines.push(line);
  }
  return lines.join('\n').trim();
}

/* ------------------------------------------------------------------ */
/* Text → HTML                                                         */
/* ------------------------------------------------------------------ */

const BULLET_RE = /^(?:[•●▪◦‣∙·○■□➢➤►▶✓✔☑❖♦◆→⁃▸]\s*|[-–—*+]\s+|o\s+(?=\p{Lu}))(\S.*)$/u;
const NUMBERED_RE = /^(?:\(?(\d{1,2})[.)]|\(?([a-h])\))\s+(\S.*)$/;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi;

function linkify(text: string): string {
  let out = '';
  let last = 0;
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text))) {
    let url = m[0];
    // Trailing punctuation belongs to the sentence; keep ")" only when balanced.
    while (/[.,;:!?'"\]}>]$/.test(url) || (url.endsWith(')') && (url.match(/\(/g) ?? []).length < (url.match(/\)/g) ?? []).length)) {
      url = url.slice(0, -1);
    }
    const start = m.index;
    const end = start + url.length;
    URL_RE.lastIndex = end;
    let href: string | null = null;
    if (url.includes('@') && !/^(?:https?:\/\/|www\.)/i.test(url)) {
      href = `mailto:${url}`;
    } else {
      try {
        const u = new URL(/^www\./i.test(url) ? `https://${url}` : url);
        if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href;
      } catch {
        href = null;
      }
    }
    if (!href) continue;
    out += escapeHtml(text.slice(last, start));
    out += `<a href="${escapeHtml(href)}" rel="noopener noreferrer nofollow" target="_blank">${escapeHtml(url)}</a>`;
    last = end;
  }
  return out + escapeHtml(text.slice(last));
}

function inline(text: string): string {
  return text.indexOf('.') === -1 && text.indexOf('@') === -1 ? escapeHtml(text) : linkify(text);
}

/** Is this plain-text line a heading ("Requirements:", "WHAT WE OFFER", "What you'll do")? */
export function isHeadingLine(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 80) return false;
  const words = t.split(/\s+/).length;
  if (words > 10) return false;
  if (/[.!?;,]$/.test(t)) return false;
  if (/[:：]$/.test(t)) return words <= 8;
  if (classifyHeading(t)) return words <= 6;
  const letters = t.replace(/[^\p{L}]/gu, '');
  return letters.length >= 4 && words <= 8 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Plain text → safe HTML. Blank lines separate paragraphs; consecutive lines
 * stay in one paragraph joined by <br>; bullet / numbered lines become real
 * lists; heading-like lines become <p><strong>…</strong></p>. Everything is
 * escaped; bare URLs and e-mail addresses are linkified.
 */
export function textToHtml(text: string): string {
  if (!text) return '';
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let para: string[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;

  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    para = [];
  };
  const flushList = () => {
    if (list && list.items.length) out.push(`<${list.type}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.type}>`);
    list = null;
  };

  for (const raw of lines) {
    const t = raw.replace(/[\u00a0\t]+/g, ' ').trim();
    if (!t) {
      flushPara();
      flushList();
      continue;
    }
    const b = BULLET_RE.exec(t);
    if (b) {
      flushPara();
      if (!list || list.type !== 'ul') {
        flushList();
        list = { type: 'ul', items: [] };
      }
      list.items.push(b[1].trim());
      continue;
    }
    const n = NUMBERED_RE.exec(t);
    if (n) {
      flushPara();
      if (!list || list.type !== 'ol') {
        flushList();
        list = { type: 'ol', items: [] };
      }
      list.items.push(n[3].trim());
      continue;
    }
    if (isHeadingLine(t)) {
      flushPara();
      flushList();
      out.push(`<p><strong>${inline(t)}</strong></p>`);
      continue;
    }
    // A wrapped continuation of the previous list item (starts lowercase).
    const openList = list as { type: 'ul' | 'ol'; items: string[] } | null;
    if (openList && openList.items.length && /^\p{Ll}/u.test(t)) {
      openList.items[openList.items.length - 1] += ` ${t}`;
      continue;
    }
    flushList();
    para.push(t);
  }
  flushPara();
  flushList();
  return out.join('\n');
}

/* ------------------------------------------------------------------ */
/* Description assembly                                                */
/* ------------------------------------------------------------------ */

export interface PreparedDescription {
  /** Sanitized HTML, or null when the source had no description at all. */
  html: string | null;
  text: string;
  /** true when the description was shortened to the payload caps. */
  clipped: boolean;
}

/** Clip plain text to the cap at a paragraph/sentence boundary. */
function clipText(text: string, max: number): string {
  const head = text.slice(0, max);
  const para = head.lastIndexOf('\n');
  const cut = para > max * 0.8 ? para : head.lastIndexOf(' ') > max * 0.8 ? head.lastIndexOf(' ') : max;
  return `${head.slice(0, cut).trimEnd()} …`;
}

/**
 * Build the description pair from the raw fields. HTML wins when it yields
 * text; HTML accidentally placed in `descriptionText` is treated as HTML and
 * tag-less "HTML" as plain text. Plain text gets a textToHtml rendering so
 * paragraphs/bullets display properly.
 */
export function prepareDescription(rawHtml: string | null | undefined, rawText: string | null | undefined): PreparedDescription {
  let htmlIn = typeof rawHtml === 'string' ? rawHtml.trim() : '';
  let textIn = typeof rawText === 'string' ? rawText.trim() : '';
  if (htmlIn && !looksLikeHtml(htmlIn)) {
    // "HTML" field that is really plain text (keep its line breaks).
    if (!textIn || textIn.length < htmlIn.length) textIn = decodeEntities(htmlIn);
    htmlIn = '';
  }
  if (!htmlIn && textIn && looksLikeHtml(textIn)) {
    htmlIn = textIn;
    textIn = '';
  }

  let html = '';
  let text = '';
  let clipped = false;
  if (htmlIn) {
    const sanitized = sanitizeJobHtmlWithInfo(htmlIn);
    html = sanitized.html;
    clipped = sanitized.clipped;
    text = htmlToText(html);
  }
  if (!text && textIn) {
    clipped = false;
    text = decodeEntities(textIn).replace(/\r\n?/g, '\n').replace(/[\u00a0\u202f]/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length > MAX_TEXT_CHARS) {
      text = clipText(text, MAX_TEXT_CHARS);
      clipped = true;
    }
    html = textToHtml(text);
    if (html.length > MAX_HTML_CHARS) html = tidy(clipHtml(html, MAX_HTML_CHARS));
  }
  if (text.length > MAX_TEXT_CHARS) {
    text = clipText(text, MAX_TEXT_CHARS);
    clipped = true;
  }
  return { html: html || null, text, clipped };
}
