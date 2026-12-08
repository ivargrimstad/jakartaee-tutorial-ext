import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractPage, isTutorialUrl, normalizePageUrl } from '../src/content.ts';

const BASE = 'https://jakarta.ee/learn/docs/jakartaee-tutorial/current/';
const PAGE_URL = `${BASE}cdi/cdi-basic/cdi-basic.html#_getting_started`;

const PAGE = `<!DOCTYPE html><html><head><title>Intro | Jakarta EE</title>
<script>alert('head')</script></head><body>
<article class="doc">
<h1 class="page">Introduction to   CDI</h1>
<div id="toc" class="toc"><ul><li>generated toc</li></ul></div>
<div class="sect1">
<h2 id="_getting_started"><a class="anchor" href="#_getting_started"></a>Getting Started</h2>
<p onclick="steal()" style="color:red">See <a href="../cdi-adv/cdi-adv.html#_alternatives">alternatives</a>,
<a href="#_getting_started">this section</a>, <a href="https://jakarta.ee/specifications/cdi/4.0/">the spec</a>
and <a href="javascript:alert(1)">this</a>.</p>
<img src="../../_images/cdi.svg" srcset="evil.png 2x" alt="Diagram">
<script>alert('body')</script>
<iframe src="https://example.org"></iframe>
<form action="https://example.org"><input name="x"></form>
<pre class="highlight"><code class="language-java" data-lang="java">@Inject Greeting greeting; <b class="conum">(1)</b></code></pre>
</div>
</article>
<div class="edit-this-page"><a href="https://github.com/jakartaee/jakartaee-tutorial/edit/main/cdi-basic.adoc">Edit this Page</a></div>
</body></html>`;

test('extractPage keeps the article, title and edit link', () => {
  const page = extractPage(PAGE, PAGE_URL);
  assert.equal(page.url, `${BASE}cdi/cdi-basic/cdi-basic.html`);
  assert.equal(page.title, 'Introduction to CDI');
  assert.equal(page.editUrl, 'https://github.com/jakartaee/jakartaee-tutorial/edit/main/cdi-basic.adoc');
  assert.match(page.html, /^<h1 class="page">/);
  assert.match(page.html, /<code class="language-java" data-lang="java">@Inject Greeting greeting; <b class="conum">\(1\)<\/b><\/code>/);
});

test('extractPage removes active and unsafe content', () => {
  const { html } = extractPage(PAGE, PAGE_URL);
  for (const forbidden of ['<script', 'alert(', '<iframe', '<form', '<input', 'onclick', 'style=', 'srcset', 'javascript:', 'generated toc', 'class="anchor"']) {
    assert.ok(!html.includes(forbidden), `should not contain ${forbidden}`);
  }
});

test('extractPage makes URLs absolute and keeps in-page anchors', () => {
  const { html } = extractPage(PAGE, PAGE_URL);
  assert.ok(html.includes(`href="${BASE}cdi/cdi-adv/cdi-adv.html#_alternatives"`));
  assert.ok(html.includes('href="#_getting_started"'));
  assert.ok(html.includes('href="https://jakarta.ee/specifications/cdi/4.0/"'));
  assert.ok(html.includes(`src="${BASE}_images/cdi.svg"`));
});

test('extractPage rejects pages without an article', () => {
  assert.throws(() => extractPage('<html><body>404</body></html>', PAGE_URL), /no article/);
});

test('isTutorialUrl accepts only pages below the base URL', () => {
  assert.ok(isTutorialUrl(`${BASE}index.html`, BASE));
  assert.ok(isTutorialUrl(BASE, BASE));
  assert.ok(isTutorialUrl(`${BASE}cdi/cdi-basic/cdi-basic.html#x`, BASE));
  assert.ok(!isTutorialUrl(`${BASE}_images/cdi.svg`, BASE));
  assert.ok(!isTutorialUrl('https://jakarta.ee/learn/docs/jakartaee-tutorial/9.1/index.html', BASE));
  assert.ok(!isTutorialUrl('https://example.org/learn/docs/jakartaee-tutorial/current/index.html', BASE));
  assert.ok(!isTutorialUrl('not a url', BASE));
});

test('normalizePageUrl drops fragment and query and names the index page', () => {
  assert.equal(normalizePageUrl(`${BASE}#top`), `${BASE}index.html`);
  assert.equal(normalizePageUrl(`${BASE}a/b.html?x=1#y`), `${BASE}a/b.html`);
});
