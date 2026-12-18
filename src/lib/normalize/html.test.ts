import { describe, expect, it } from 'vitest';
import {
  MAX_HTML_CHARS,
  MAX_TEXT_CHARS,
  cleanInlineText,
  decodeEscapedHtml,
  htmlToText,
  prepareDescription,
  sanitizeJobHtml,
  sanitizeJobHtmlWithInfo,
  textToHtml,
} from './html';

describe('sanitizeJobHtml', () => {
  it('removes scripts, styles, iframes, event handlers and presentational attributes', () => {
    const out = sanitizeJobHtml(
      '<div class="x" id="y" style="color:red" onclick="evil()"><p onmouseover="x()">Hello <b>world</b></p>' +
        '<script>alert(1)</script><style>p{}</style><iframe src="https://evil.example"></iframe><img src=x onerror=alert(1)></div>',
    );
    expect(out).toBe('<p>Hello <b>world</b></p>');
    expect(out).not.toMatch(/script|style|onclick|onerror|iframe|class=|id=/i);
  });

  it('keeps http/https/mailto links with safe rel/target and drops javascript: links (text kept)', () => {
    const out = sanitizeJobHtml(
      '<p><a href="https://acme.com/jobs/1" onclick="x()">Apply</a> or <a href="mailto:jobs@acme.com">email</a> ' +
        '<a href="javascript:alert(1)">click</a> <a href="data:text/html,hi">data</a></p>',
    );
    expect(out).toContain('<a href="https://acme.com/jobs/1" rel="noopener noreferrer nofollow" target="_blank">Apply</a>');
    expect(out).toContain('<a href="mailto:jobs@acme.com" rel="noopener noreferrer nofollow" target="_blank">email</a>');
    expect(out).not.toMatch(/javascript:|data:/i);
    expect(out).toContain('click');
    expect(out).toContain('data');
  });

  it('decodes double-escaped Greenhouse content', () => {
    const once = '&lt;p&gt;We are &lt;strong&gt;hiring&lt;/strong&gt;&lt;/p&gt;';
    const twice = '&amp;lt;p&amp;gt;We are &amp;lt;strong&amp;gt;hiring&amp;lt;/strong&amp;gt;&amp;lt;/p&amp;gt;';
    expect(sanitizeJobHtml(once)).toBe('<p>We are <strong>hiring</strong></p>');
    expect(sanitizeJobHtml(twice)).toBe('<p>We are <strong>hiring</strong></p>');
  });

  it('does not decode real HTML that merely mentions an escaped tag', () => {
    const html = '<p>Use &lt;div&gt; elements wisely</p><p>Second</p><p>Third</p>';
    expect(decodeEscapedHtml(html)).toBe(html);
  });

  it('maps layout containers to paragraphs without producing <p><ul> nesting', () => {
    const out = sanitizeJobHtml('<div>Intro<ul><li>One</li><li>Two</li></ul></div><section><h2>Title</h2></section>');
    expect(out).not.toMatch(/<p>\s*<(?:ul|h2)/);
    expect(out).toContain('<ul><li>One</li><li>Two</li></ul>');
    expect(out).toContain('<h2>Title</h2>');
    expect(out).toContain('Intro');
  });

  it('strips empty paragraphs and stray breaks', () => {
    const out = sanitizeJobHtml('<p>&nbsp;</p><p><br></p><p>Real content</p><p> </p><ul><li></li></ul>');
    expect(out).toBe('<p>Real content</p>');
  });

  it('enforces the payload cap and reports clipping', () => {
    const big = Array.from({ length: 4_000 }, (_, i) => `<p>Paragraph ${i} with some descriptive text about the role.</p>`).join('');
    const { html, clipped } = sanitizeJobHtmlWithInfo(big);
    expect(clipped).toBe(true);
    expect(html.length).toBeLessThanOrEqual(MAX_HTML_CHARS + 20);
    expect(html.endsWith('</p>')).toBe(true);
  });

  it('returns an empty string for empty input', () => {
    expect(sanitizeJobHtml('')).toBe('');
  });
});

describe('htmlToText', () => {
  it('turns blocks into paragraphs and list items into bullets', () => {
    const text = htmlToText('<h3>What you will do</h3><ul><li>Build APIs</li><li>Ship <b>fast</b></li></ul><p>Line one<br>Line two</p>');
    expect(text).toBe('What you will do\n\n• Build APIs\n• Ship fast\n\nLine one\nLine two');
  });

  it('decodes entities and normalizes whitespace', () => {
    expect(htmlToText('<p>R&amp;D&nbsp;team &ndash; caf&eacute;</p>\n\n   <p>Next</p>')).toBe('R&D team – café\n\nNext');
  });

  it('separates table cells', () => {
    expect(htmlToText('<table><tr><td>Salary</td><td>$100k</td></tr></table>')).toBe('Salary | $100k');
  });

  it('merges bullets whose content is wrapped in a paragraph', () => {
    expect(htmlToText('<ul><li><p>Nested paragraph item</p></li></ul>')).toBe('• Nested paragraph item');
  });
});

describe('textToHtml', () => {
  it('creates paragraphs, bullet lists and numbered lists', () => {
    const html = textToHtml('We are hiring.\n\nResponsibilities:\n- Build things\n- Fix bugs\n\n1. Apply online\n2. Interview');
    expect(html).toContain('<p>We are hiring.</p>');
    expect(html).toContain('<p><strong>Responsibilities:</strong></p>');
    expect(html).toContain('<ul><li>Build things</li><li>Fix bugs</li></ul>');
    expect(html).toContain('<ol><li>Apply online</li><li>Interview</li></ol>');
  });

  it('escapes all markup in plain text', () => {
    const html = textToHtml('Use <script>alert("x")</script> & enjoy');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp; enjoy');
  });

  it('linkifies bare URLs and emails safely, excluding trailing punctuation', () => {
    const html = textToHtml('Apply at https://acme.com/jobs/1. Questions: jobs@acme.com');
    expect(html).toContain('<a href="https://acme.com/jobs/1" rel="noopener noreferrer nofollow" target="_blank">https://acme.com/jobs/1</a>.');
    expect(html).toContain('href="mailto:jobs@acme.com"');
  });

  it('supports unicode bullets', () => {
    expect(textToHtml('• One\n• Two')).toBe('<ul><li>One</li><li>Two</li></ul>');
  });
});

describe('prepareDescription', () => {
  it('uses sanitized HTML and derives text', () => {
    const d = prepareDescription('<p>Hello <em>there</em></p>', null);
    expect(d.html).toBe('<p>Hello <em>there</em></p>');
    expect(d.text).toBe('Hello there');
    expect(d.clipped).toBe(false);
  });

  it('renders plain-text sources as HTML preserving bullets', () => {
    const d = prepareDescription(null, 'About us\nWe build tools.\n\n* Remote first\n* Great team');
    expect(d.text).toContain('* Remote first');
    expect(d.html).toContain('<ul><li>Remote first</li><li>Great team</li></ul>');
  });

  it('treats HTML placed in the text field as HTML, and tag-less "HTML" as text', () => {
    expect(prepareDescription(null, '<p>Real <b>markup</b></p>').text).toBe('Real markup');
    const d = prepareDescription('Just text\nwith lines', null);
    expect(d.text).toBe('Just text\nwith lines');
  });

  it('returns null html and empty text when nothing is provided', () => {
    expect(prepareDescription(undefined, undefined)).toEqual({ html: null, text: '', clipped: false });
  });

  it('caps very long plain text', () => {
    const d = prepareDescription(null, 'word '.repeat(10_000));
    expect(d.text.length).toBeLessThanOrEqual(MAX_TEXT_CHARS + 2);
    expect(d.clipped).toBe(true);
  });
});

describe('cleanInlineText', () => {
  it('strips tags, decodes entities and collapses whitespace', () => {
    expect(cleanInlineText('  Senior&nbsp;<b>Engineer</b>\n &amp; Lead ')).toBe('Senior Engineer & Lead');
  });
});
