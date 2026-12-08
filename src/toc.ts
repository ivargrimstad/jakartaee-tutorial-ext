/**
 * Table of contents model and the parsers that build it from the published
 * (Antora generated) tutorial site. No dependency on the vscode API so that it
 * can be shared by the extension, the data generator script and the tests.
 */
import { parse, type HTMLElement } from 'node-html-parser';

export interface TocSection {
  /** Anchor id of the section heading, without '#'. */
  id: string;
  title: string;
}

export interface TocGroup {
  kind: 'group';
  title: string;
  children: TocEntry[];
}

export interface TocPage {
  kind: 'page';
  title: string;
  /** Path of the page relative to the tutorial base URL, e.g. `cdi/cdi-basic/cdi-basic.html`. */
  path: string;
  sections: TocSection[];
}

export type TocEntry = TocGroup | TocPage;

export interface Toc {
  /** Title of the tutorial, taken from the navigation header. */
  title: string;
  /** Version of the tutorial the contents were generated from, if known. */
  version?: string;
  /** ISO timestamp of when the contents were generated. */
  generated: string;
  /** The tutorial landing page. */
  home: TocPage;
  entries: TocEntry[];
}

/** A flattened, searchable view of one page or section. */
export interface TocTopic {
  title: string;
  /** Path relative to the base URL, including `#fragment` for sections. */
  path: string;
  /** Breadcrumb of group and page titles above the topic. */
  trail: string[];
  isSection: boolean;
}

function text(el: HTMLElement | null | undefined): string {
  return (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** Strips the query and fragment from a relative page path. */
function cleanPath(href: string): string {
  return href.replace(/[?#].*$/, '').replace(/^\.\//, '');
}

function parseList(list: HTMLElement): TocEntry[] {
  const entries: TocEntry[] = [];
  for (const item of list.childNodes) {
    if (!isElement(item) || !item.classList.contains('nav-item')) {
      continue;
    }
    const link = item.childNodes.find(
      (n): n is HTMLElement => isElement(n) && n.tagName === 'A' && n.classList.contains('nav-link'),
    );
    const label = item.childNodes.find(
      (n): n is HTMLElement => isElement(n) && n.tagName === 'SPAN' && n.classList.contains('nav-text'),
    );
    const subList = item.childNodes.find(
      (n): n is HTMLElement => isElement(n) && n.tagName === 'UL',
    );
    const children = subList ? parseList(subList) : [];
    const href = link?.getAttribute('href');
    if (href && !/^[a-z]+:/i.test(href)) {
      entries.push({ kind: 'page', title: text(link), path: cleanPath(href), sections: [] });
      // Antora allows a linked nav entry to have children; keep them as siblings
      // in a group so that nothing is lost.
      if (children.length > 0) {
        entries.push({ kind: 'group', title: text(link), children });
      }
    } else if (children.length > 0) {
      entries.push({ kind: 'group', title: text(label ?? link), children });
    }
  }
  return entries;
}

function isElement(node: unknown): node is HTMLElement {
  return typeof node === 'object' && node !== null && 'tagName' in node && (node as HTMLElement).nodeType === 1;
}

/**
 * Parses the navigation menu of any page of the published tutorial.
 * Page paths in an Antora nav are relative to the page they appear on, so pass
 * the landing page (`index.html`) to get paths relative to the base URL.
 */
export function parseNav(html: string): Omit<Toc, 'generated'> {
  const root = parse(html);
  const menu = root.querySelector('nav.nav-menu');
  if (!menu) {
    throw new Error('The page has no navigation menu (nav.nav-menu).');
  }
  const header = menu.querySelector('h3.title a') ?? menu.querySelector('h3.title');
  const homeHref = header?.getAttribute('href') ?? 'index.html';
  const list = menu.childNodes.find((n): n is HTMLElement => isElement(n) && n.tagName === 'UL');
  const entries = list ? parseList(list) : [];
  if (entries.length === 0) {
    throw new Error('The navigation menu is empty.');
  }
  const version = root.querySelector('[data-version]')?.getAttribute('data-version') ?? undefined;
  const title = text(header) || 'Jakarta EE Tutorial';
  return {
    title,
    version,
    home: { kind: 'page', title, path: cleanPath(homeHref), sections: [] },
    entries,
  };
}

/** Extracts the top level sections (`h2` headings) of a tutorial page. */
export function parseSections(html: string): TocSection[] {
  const root = parse(html);
  const article = root.querySelector('article.doc') ?? root;
  return article
    .querySelectorAll('.sect1 > h2[id]')
    .map((h) => ({ id: h.getAttribute('id') ?? '', title: text(h) }))
    .filter((s) => s.id && s.title);
}

/** Visits every page of a table of contents, the landing page first. */
export function allPages(toc: Pick<Toc, 'home' | 'entries'>): TocPage[] {
  const pages: TocPage[] = [toc.home];
  const visit = (entries: TocEntry[]) => {
    for (const e of entries) {
      if (e.kind === 'page') {
        pages.push(e);
      } else {
        visit(e.children);
      }
    }
  };
  visit(toc.entries);
  return pages;
}

/** Flattens a table of contents into a list of topics for quick search. */
export function flatten(toc: Toc): TocTopic[] {
  const topics: TocTopic[] = [];
  const addPage = (page: TocPage, trail: string[]) => {
    topics.push({ title: page.title, path: page.path, trail, isSection: false });
    for (const s of page.sections) {
      topics.push({ title: s.title, path: `${page.path}#${s.id}`, trail: [...trail, page.title], isSection: true });
    }
  };
  const visit = (entries: TocEntry[], trail: string[]) => {
    for (const e of entries) {
      if (e.kind === 'page') {
        addPage(e, trail);
      } else {
        visit(e.children, [...trail, e.title]);
      }
    }
  };
  addPage(toc.home, []);
  visit(toc.entries, []);
  return topics;
}

export type Fetcher = (url: string) => Promise<string>;

/**
 * Builds the table of contents from the live site: reads the navigation from the
 * landing page, then fetches each page to collect its sections.
 */
export async function fetchToc(
  baseUrl: string,
  fetchText: Fetcher,
  onProgress?: (done: number, total: number) => void,
  concurrency = 6,
): Promise<Toc> {
  const nav = parseNav(await fetchText(new URL('index.html', baseUrl).toString()));
  const pages = allPages(nav);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const page = pages[next++];
      try {
        page.sections = parseSections(await fetchText(new URL(page.path, baseUrl).toString()));
      } catch {
        // A page that cannot be fetched keeps an empty section list; the page itself is still listed.
        page.sections = [];
      }
      onProgress?.(++done, pages.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, worker));
  return { ...nav, generated: new Date().toISOString() };
}

/** Validates the shape of a stored table of contents. */
export function isToc(value: unknown): value is Toc {
  const v = value as Toc;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.title === 'string' &&
    typeof v.home?.path === 'string' &&
    Array.isArray(v.entries)
  );
}
