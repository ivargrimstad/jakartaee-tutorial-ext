import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allPages, fetchToc, flatten, isToc, parseNav, parseSections, type TocGroup } from '../src/toc.ts';

const INDEX = `<!DOCTYPE html><html><body>
<div class="body" data-component="jakartaee-tutorial" data-version="10">
<nav class="nav-menu">
  <h3 class="title"><a href="index.html">Jakarta EE Tutorial</a></h3>
  <ul class="nav-list">
    <li class="nav-item" data-depth="0">
      <button class="nav-item-toggle"></button>
      <span class="nav-text">Introduction</span>
      <ul class="nav-list">
        <li class="nav-item" data-depth="1">
          <a class="nav-link" href="intro/overview/overview.html">Overview</a>
        </li>
      </ul>
    </li>
    <li class="nav-item" data-depth="0">
      <span class="nav-text">Jakarta EE Core Profile</span>
      <ul class="nav-list">
        <li class="nav-item" data-depth="1">
          <span class="nav-text">Jakarta CDI Lite</span>
          <ul class="nav-list">
            <li class="nav-item" data-depth="2">
              <a class="nav-link" href="cdi/cdi-basic/cdi-basic.html#top">Introduction to
                Jakarta Contexts and Dependency Injection</a>
            </li>
          </ul>
        </li>
        <li class="nav-item" data-depth="1">
          <a class="nav-link" href="https://example.org/elsewhere">External</a>
        </li>
      </ul>
    </li>
  </ul>
</nav>
<article class="doc"><h1 class="page">Jakarta EE Tutorial</h1>
<div class="sect1"><h2 id="_legal"><a class="anchor" href="#_legal"></a>Legal</h2></div>
</article>
</div></body></html>`;

const CHAPTER = `<html><body><article class="doc">
<h1 class="page">Introduction to CDI</h1>
<div class="sect1"><h2 id="_getting_started"><a class="anchor" href="#_getting_started"></a>Getting Started</h2>
  <div class="sectionbody"><div class="sect2"><h3 id="_nested">Nested</h3></div></div>
</div>
<div class="sect1"><h2 id="_overview_of_cdi">Overview of   CDI</h2></div>
<div class="sect1"><h2>No id</h2></div>
</article></body></html>`;

test('parseNav reads groups, pages and the landing page', () => {
  const nav = parseNav(INDEX);
  assert.equal(nav.title, 'Jakarta EE Tutorial');
  assert.equal(nav.version, '10');
  assert.deepEqual(nav.home, { kind: 'page', title: 'Jakarta EE Tutorial', path: 'index.html', sections: [] });
  assert.equal(nav.entries.length, 2);

  const [intro, core] = nav.entries as TocGroup[];
  assert.equal(intro.kind, 'group');
  assert.equal(intro.title, 'Introduction');
  assert.deepEqual(intro.children, [{ kind: 'page', title: 'Overview', path: 'intro/overview/overview.html', sections: [] }]);

  assert.equal(core.title, 'Jakarta EE Core Profile');
  assert.equal(core.children.length, 1, 'external links are skipped');
  const cdi = core.children[0] as TocGroup;
  assert.equal(cdi.title, 'Jakarta CDI Lite');
  assert.deepEqual(cdi.children[0], {
    kind: 'page',
    title: 'Introduction to Jakarta Contexts and Dependency Injection',
    path: 'cdi/cdi-basic/cdi-basic.html',
    sections: [],
  });
});

test('parseNav rejects pages without navigation', () => {
  assert.throws(() => parseNav('<html><body><p>Not found</p></body></html>'), /navigation menu/);
});

test('parseSections returns top level sections with ids only', () => {
  assert.deepEqual(parseSections(CHAPTER), [
    { id: '_getting_started', title: 'Getting Started' },
    { id: '_overview_of_cdi', title: 'Overview of CDI' },
  ]);
});

test('fetchToc fills in sections and survives failing pages', async () => {
  const pages: Record<string, string> = {
    'https://example.org/tutorial/index.html': INDEX,
    'https://example.org/tutorial/cdi/cdi-basic/cdi-basic.html': CHAPTER,
  };
  const progress: number[] = [];
  const toc = await fetchToc(
    'https://example.org/tutorial/',
    async (url) => {
      if (!(url in pages)) {
        throw new Error(`404 ${url}`);
      }
      return pages[url];
    },
    (done) => progress.push(done),
  );
  assert.ok(isToc(toc));
  assert.deepEqual(
    allPages(toc).map((p) => [p.path, p.sections.length]),
    [
      ['index.html', 1],
      ['intro/overview/overview.html', 0],
      ['cdi/cdi-basic/cdi-basic.html', 2],
    ],
  );
  assert.deepEqual(progress.sort(), [1, 2, 3]);
});

test('flatten lists pages and sections with their trail', () => {
  const nav = parseNav(INDEX);
  const cdi = allPages(nav).find((p) => p.path.startsWith('cdi/'))!;
  cdi.sections = parseSections(CHAPTER);
  const topics = flatten({ ...nav, generated: '' });
  assert.deepEqual(
    topics.map((t) => [t.title, t.path, t.trail.join(' > ')]),
    [
      ['Jakarta EE Tutorial', 'index.html', ''],
      ['Overview', 'intro/overview/overview.html', 'Introduction'],
      [
        'Introduction to Jakarta Contexts and Dependency Injection',
        'cdi/cdi-basic/cdi-basic.html',
        'Jakarta EE Core Profile > Jakarta CDI Lite',
      ],
      [
        'Getting Started',
        'cdi/cdi-basic/cdi-basic.html#_getting_started',
        'Jakarta EE Core Profile > Jakarta CDI Lite > Introduction to Jakarta Contexts and Dependency Injection',
      ],
      [
        'Overview of CDI',
        'cdi/cdi-basic/cdi-basic.html#_overview_of_cdi',
        'Jakarta EE Core Profile > Jakarta CDI Lite > Introduction to Jakarta Contexts and Dependency Injection',
      ],
    ],
  );
});

test('the bundled table of contents is valid', async () => {
  const { readFile } = await import('node:fs/promises');
  const toc = JSON.parse(await readFile(new URL('../resources/toc.json', import.meta.url), 'utf8'));
  assert.ok(isToc(toc));
  assert.ok(allPages(toc).length > 10);
  for (const page of allPages(toc)) {
    assert.match(page.path, /^[\w./-]+\.html$/, page.path);
  }
});
