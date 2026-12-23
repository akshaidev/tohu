import { Fragment, useMemo, type ReactNode } from 'react';

export function normalizeMathText(raw: string): string {
  return raw
    .replace(/\\le(?:q)?\b/g, '≤')
    .replace(/\\ge(?:q)?\b/g, '≥')
    .replace(/\\ne(?:q)?\b/g, '≠')
    .replace(/\\lt\b/g, '<')
    .replace(/\\gt\b/g, '>')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\dots|\\ldots/g, '…')
    .replace(/\\_/g, '_')
    .replace(/\^\{([^}]+)\}/g, '^$1')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .trim();
}

export function extractPlainPreview(html?: string | null): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('inlinemath, blockmath').forEach((el) => {
    el.textContent = ` ${normalizeMathText(el.textContent ?? '')} `;
  });
  return (doc.body.textContent ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSafeHttpUrl(raw?: string | null): raw is string {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'ul',
  'ol',
  'li',
  'pre',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
]);
const DROP_TAGS = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'noscript']);

function renderSafeNode(node: ChildNode, key: string): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? '').replace(/\u00a0/g, ' ');
    return text ? <Fragment key={key}>{text}</Fragment> : null;
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (DROP_TAGS.has(tag)) {
    return null;
  }

  if (tag === 'br') {
    return <br key={key} />;
  }

  if (tag === 'img') {
    const src = el.getAttribute('src');
    if (!isSafeHttpUrl(src)) return null;
    const alt = el.getAttribute('alt') ?? 'Question illustration';
    return <img key={key} src={src} alt={alt} className="aq-inline-img" loading="lazy" />;
  }

  if (tag === 'inlinemath' || tag === 'blockmath') {
    return (
      <span key={key} className={tag === 'blockmath' ? 'aq-block-math' : 'aq-inline-math'}>
        {normalizeMathText(el.textContent ?? '')}
      </span>
    );
  }

  const children = Array.from(el.childNodes).map((child, idx) =>
    renderSafeNode(child, `${key}-${idx}`)
  );

  if (tag === 'strong' || tag === 'b') return <strong key={key}>{children}</strong>;
  if (tag === 'em' || tag === 'i') return <em key={key}>{children}</em>;
  if (tag === 'code') return <code key={key}>{children}</code>;
  if (tag === 'pre') return <pre key={key}>{children}</pre>;
  if (tag === 'ul') return <ul key={key}>{children}</ul>;
  if (tag === 'ol') return <ol key={key}>{children}</ol>;
  if (tag === 'li') return <li key={key}>{children}</li>;
  if (tag === 'sup') return <sup key={key}>{children}</sup>;
  if (tag === 'sub') return <sub key={key}>{children}</sub>;

  if (BLOCK_TAGS.has(tag)) {
    return <p key={key}>{children}</p>;
  }

  return <Fragment key={key}>{children}</Fragment>;
}

export function SafeRichText({ html, className }: { html: string; className?: string }) {
  const content = useMemo(() => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const nodes = Array.from(doc.body.childNodes);
    return nodes.map((node, idx) => renderSafeNode(node, `n-${idx}`));
  }, [html]);

  return <div className={className ? `aq-rich-text ${className}` : 'aq-rich-text'}>{content}</div>;
}
