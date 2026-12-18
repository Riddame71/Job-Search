/**
 * Responsibilities / requirements / preferred / benefits / about extraction
 * from the sanitized description HTML (PRD §9).
 *
 * Headings are h1–h6, bold-only paragraphs/lines (<p><strong>Heading</strong></p>,
 * "<b>What you'll do</b><br>"), inline bold labels ("<strong>Requirements:</strong> …")
 * and — for HTML produced by textToHtml — the bold heading lines it emits.
 * Items are list items (or sentences of paragraphs when a section has no list),
 * trimmed, <= 25 per section. Unknown headings end the current section.
 * OWNER: normalization agent (L1b).
 */
import type { JobSections } from '@/lib/types';
import { classifyHeading, type SectionKey } from './headings';
import { decodeEntities } from './html';

export interface Block {
  kind: 'heading' | 'li' | 'p';
  text: string;
}

const MAX_ITEMS = 25;
const MAX_ITEM_CHARS = 400;
const MAX_ABOUT_CHARS = 1500;

const BLOCK_BOUNDARY = new Set(['p', 'li', 'ul', 'ol', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'tr', 'td', 'th', 'blockquote', 'pre', 'hr', 'thead', 'tbody']);

/** Split sanitized HTML into heading / list-item / paragraph blocks. */
export function htmlToBlocks(html: string): Block[] {
  const blocks: Block[] = [];
  if (!html) return blocks;
  const re = /<(\/?)([a-z][a-z0-9]*)[^>]*>|([^<]+)/gi;
  let buf = '';
  let boldChars = 0;
  let textChars = 0;
  let boldDepth = 0;
  let headingDepth = 0;
  let liDepth = 0;
  /** Text of a leading bold run in the current block ("Requirements:" in "<strong>Requirements:</strong> …"). */
  let leadBold = '';
  let leadBoldOpen = true;

  const flush = () => {
    const text = decodeEntities(buf).replace(/\s+/g, ' ').trim();
    if (text) {
      const allBold = textChars > 0 && boldChars >= textChars;
      if (headingDepth > 0 || (allBold && text.length <= 120 && liDepth === 0)) {
        blocks.push({ kind: 'heading', text });
      } else {
        const lead = decodeEntities(leadBold).replace(/\s+/g, ' ').trim();
        // Inline label: "<strong>Requirements:</strong> 5+ years …" → heading + paragraph.
        if (liDepth === 0 && lead && lead.length < text.length && lead.length <= 60 && classifyHeading(lead)) {
          blocks.push({ kind: 'heading', text: lead });
          const rest = text.slice(text.indexOf(lead) + lead.length).trim();
          if (rest) blocks.push({ kind: 'p', text: rest });
        } else {
          blocks.push({ kind: liDepth > 0 ? 'li' : 'p', text });
        }
      }
    }
    buf = '';
    boldChars = 0;
    textChars = 0;
    leadBold = '';
    leadBoldOpen = true;
  };

  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    if (m[3] !== undefined) {
      const t = m[3];
      buf += t;
      const visible = t.replace(/\s|&nbsp;/g, '').length;
      textChars += visible;
      if (boldDepth > 0) {
        boldChars += visible;
        if (leadBoldOpen) leadBold += t;
      } else if (visible > 0) {
        leadBoldOpen = false;
      }
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (tag === 'strong' || tag === 'b') {
      boldDepth = Math.max(0, boldDepth + (closing ? -1 : 1));
      continue;
    }
    if (!BLOCK_BOUNDARY.has(tag)) {
      // Inline tags (a, em, i, u, code, span…) do not break blocks.
      continue;
    }
    if (tag === 'td' || tag === 'th') {
      if (closing) buf += ' ';
      continue;
    }
    flush();
    if (/^h[1-6]$/.test(tag)) headingDepth = Math.max(0, headingDepth + (closing ? -1 : 1));
    if (tag === 'li') liDepth = Math.max(0, liDepth + (closing ? -1 : 1));
  }
  flush();
  return blocks;
}

/** Split a paragraph into sentences (keeps abbreviations like "e.g." together reasonably). */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[\p{Lu}\d"“(])/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanItem(s: string): string {
  const t = s.replace(/^[•●▪◦‣∙·*\-–—✓✔☑➢➤►▶→\s]+/, '').trim();
  return t.length > MAX_ITEM_CHARS ? `${t.slice(0, MAX_ITEM_CHARS - 1).trimEnd()}…` : t;
}

/** Extract structured sections from sanitized description HTML. */
export function extractSections(html: string | null): JobSections {
  const out: JobSections = { responsibilities: [], requirements: [], preferred: [], benefits: [], about: null };
  if (!html) return out;
  const blocks = htmlToBlocks(html);
  if (!blocks.some((b) => b.kind === 'heading')) return out;

  const acc: Record<Exclude<SectionKey, 'about'>, { li: string[]; p: string[] }> = {
    responsibilities: { li: [], p: [] },
    requirements: { li: [], p: [] },
    preferred: { li: [], p: [] },
    benefits: { li: [], p: [] },
  };
  const about: string[] = [];
  let current: SectionKey | null = null;
  let aboutDone = false;

  for (const b of blocks) {
    if (b.kind === 'heading') {
      const key = classifyHeading(b.text);
      if (current === 'about' && key !== 'about' && about.length) aboutDone = true;
      current = key;
      continue;
    }
    if (!current) continue;
    if (current === 'about') {
      if (!aboutDone) about.push(b.text);
      continue;
    }
    const bucket = acc[current];
    if (b.kind === 'li') bucket.li.push(b.text);
    else if (!/[:：]$/.test(b.text)) bucket.p.push(b.text); // skip lead-ins like "You will:"
  }

  for (const key of ['responsibilities', 'requirements', 'preferred', 'benefits'] as const) {
    const { li, p } = acc[key];
    const raw = li.length ? li : p.flatMap(sentences);
    const seen = new Set<string>();
    const items: string[] = [];
    for (const r of raw) {
      const item = cleanItem(r);
      if (item.length < 3) continue;
      const k = item.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      items.push(item);
      if (items.length >= MAX_ITEMS) break;
    }
    out[key] = items;
  }
  if (about.length) {
    const text = about.join('\n\n').trim();
    out.about = text.length > MAX_ABOUT_CHARS ? `${text.slice(0, MAX_ABOUT_CHARS - 1).trimEnd()}…` : text;
  }
  return out;
}
