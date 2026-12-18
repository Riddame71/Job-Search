'use client';
/**
 * Full job description. HTML (already sanitized server-side) is sanitized
 * again in the browser with DOMPurify before rendering; plain text is rendered
 * as paragraphs and bullet lists.
 */
import { useMemo, type ReactNode } from 'react';
import DOMPurify from 'dompurify';
import { useIsClient } from '@/components/layout/hooks';

const FORBID_TAGS = [
  'style',
  'script',
  'iframe',
  'frame',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'object',
  'embed',
  'svg',
  'math',
  'video',
  'audio',
  'source',
  'link',
  'meta',
  'base',
];
const FORBID_ATTR = ['style', 'class', 'id', 'width', 'height', 'align', 'bgcolor', 'color', 'face', 'size', 'srcset'];

let hooksInstalled = false;

function sanitizeDescription(html: string): string {
  if (!DOMPurify.isSupported) return '';
  if (!hooksInstalled) {
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      if (!(node instanceof Element)) return;
      if (node.tagName === 'A') {
        if (node.hasAttribute('href')) {
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer nofollow');
        }
      } else if (node.tagName === 'IMG') {
        node.setAttribute('loading', 'lazy');
        node.setAttribute('referrerpolicy', 'no-referrer');
        if (!node.hasAttribute('alt')) node.setAttribute('alt', '');
      }
    });
    hooksInstalled = true;
  }
  const clean = DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS,
    FORBID_ATTR,
  });
  // Keep the page's heading outline intact: description headings sit below our section headings.
  return clean.replace(/<(\/?)h[12](?=[\s>])/gi, '<$1h3').replace(/<(\/?)h[56](?=[\s>])/gi, '<$1h4');
}

const BULLET = /^(?:[-*•·▪◦‣●■–]|\d{1,2}[.)])\s+/;
const NUMBERED = /^\d{1,2}[.)]\s+/;

/** Plain text → paragraphs and lists (consecutive bullet lines become a list). */
function renderPlainText(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  blocks.forEach((block, bi) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    let para: string[] = [];
    let list: string[] = [];
    let numbered = false;
    const flushPara = () => {
      if (!para.length) return;
      const items = para;
      out.push(
        <p key={`p${bi}-${out.length}`}>
          {items.map((l, i) => (
            <span key={i}>
              {i > 0 && <br />}
              {l}
            </span>
          ))}
        </p>,
      );
      para = [];
    };
    const flushList = () => {
      if (!list.length) return;
      const items = list.map((l, i) => <li key={i}>{l.replace(BULLET, '')}</li>);
      out.push(numbered ? <ol key={`l${bi}-${out.length}`}>{items}</ol> : <ul key={`l${bi}-${out.length}`}>{items}</ul>);
      list = [];
    };
    for (const line of lines) {
      if (BULLET.test(line)) {
        if (!list.length) numbered = NUMBERED.test(line);
        flushPara();
        list.push(line);
      } else {
        flushList();
        para.push(line);
      }
    }
    flushPara();
    flushList();
  });
  return out;
}

export function JobDescription({ html, text }: { html: string | null; text: string }) {
  const isClient = useIsClient();
  const safeHtml = useMemo(() => (isClient && html?.trim() ? sanitizeDescription(html) : null), [isClient, html]);
  const paragraphs = useMemo(() => (text.trim() ? renderPlainText(text) : null), [text]);

  if (safeHtml) {
    return <div className="job-prose" dangerouslySetInnerHTML={{ __html: safeHtml }} />;
  }
  if (paragraphs?.length) {
    return <div className="job-prose">{paragraphs}</div>;
  }
  return null;
}
