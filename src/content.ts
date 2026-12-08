/**
 * Turns a published tutorial page into a self-contained HTML fragment that is
 * safe to show in a webview: only the article is kept, scripts and event
 * handlers are removed and every URL is made absolute.
 */
import { parse, type HTMLElement } from 'node-html-parser';

export interface TutorialPage {
  /** Absolute URL of the page, without fragment. */
  url: string;
  title: string;
  /** Sanitised article HTML. */
  html: string;
  /** Link to the page source on GitHub, if the site provides one. */
  editUrl?: string;
}

const REMOVED_ELEMENTS = [
  'script',
  'style',
  'link',
  'meta',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'base',
  'noscript',
];

const URL_ATTRIBUTES = ['href', 'src', 'poster', 'cite', 'data'];
const SAFE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Removes the fragment from a URL. */
export function stripFragment(url: string): string {
  const u = new URL(url);
  u.hash = '';
  return u.toString();
}

/** Whether a URL points at a page of the tutorial published at `baseUrl`. */
export function isTutorialUrl(url: string, baseUrl: string): boolean {
  let u: URL;
  let base: URL;
  try {
    u = new URL(url);
    base = new URL(baseUrl);
  } catch {
    return false;
  }
  if (u.origin !== base.origin || !u.pathname.startsWith(base.pathname)) {
    return false;
  }
  const rest = u.pathname.slice(base.pathname.length);
  return rest === '' || rest.endsWith('/') || rest.endsWith('.html');
}

/** Normalises a tutorial page URL so that `…/` and `…/index.html` are the same page. */
export function normalizePageUrl(url: string): string {
  const u = new URL(url);
  u.hash = '';
  u.search = '';
  if (u.pathname.endsWith('/')) {
    u.pathname += 'index.html';
  }
  return u.toString();
}

function absolutize(value: string, pageUrl: string): string | undefined {
  const trimmed = value.trim();
  if (trimmed.startsWith('#')) {
    return trimmed;
  }
  try {
    const u = new URL(trimmed, pageUrl);
    return SAFE_PROTOCOLS.has(u.protocol) ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

function sanitize(root: HTMLElement, pageUrl: string): void {
  for (const tag of REMOVED_ELEMENTS) {
    for (const el of root.querySelectorAll(tag)) {
      el.remove();
    }
  }
  for (const el of root.querySelectorAll('*')) {
    for (const name of Object.keys(el.attributes)) {
      const lower = name.toLowerCase();
      if (lower.startsWith('on') || lower === 'style' || lower === 'srcset' || lower === 'formaction') {
        el.removeAttribute(name);
      } else if (URL_ATTRIBUTES.includes(lower)) {
        const value = absolutize(el.getAttribute(name) ?? '', pageUrl);
        if (value === undefined) {
          el.removeAttribute(name);
        } else {
          el.setAttribute(name, value);
        }
      }
    }
  }
}

/** Extracts and sanitises the article of a published tutorial page. */
export function extractPage(html: string, pageUrl: string): TutorialPage {
  const root = parse(html, { comment: false });
  const article = root.querySelector('article.doc');
  if (!article) {
    throw new Error('This page does not look like a tutorial page (no article found).');
  }
  const url = stripFragment(pageUrl);
  // Navigation that Antora puts inside the article duplicates the reader's own controls.
  for (const el of article.querySelectorAll('nav, .toc')) {
    el.remove();
  }
  // Heading anchors are empty links that only make sense on the website.
  for (const el of article.querySelectorAll('a.anchor')) {
    el.remove();
  }
  sanitize(article, url);
  const title =
    article.querySelector('h1.page')?.textContent.replace(/\s+/g, ' ').trim() ||
    root.querySelector('title')?.textContent.replace(/\s+/g, ' ').trim() ||
    'Jakarta EE Tutorial';
  const editHref = root.querySelector('.edit-this-page a')?.getAttribute('href');
  const editUrl = editHref ? absolutize(editHref, url) : undefined;
  return {
    url,
    title,
    html: article.innerHTML.trim(),
    editUrl: editUrl && !editUrl.startsWith('#') ? editUrl : undefined,
  };
}
