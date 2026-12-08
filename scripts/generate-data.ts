/**
 * Regenerates the data bundled with the extension:
 *
 *   resources/toc.json       table of contents of the published tutorial
 *   resources/examples.json  catalog of the tutorial examples
 *
 * Usage: npm run generate-data [-- --base-url <url>] [-- --only toc|examples]
 * Set GITHUB_TOKEN to avoid the GitHub API rate limit.
 */
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { fetchToc } from '../src/toc.ts';
import { buildCatalog, type ExampleCatalog } from '../src/examples.ts';

const { values } = parseArgs({
  options: {
    'base-url': { type: 'string', default: 'https://jakarta.ee/learn/docs/jakartaee-tutorial/current/' },
    repository: { type: 'string', default: 'https://github.com/eclipse-ee4j/jakartaee-examples' },
    branch: { type: 'string', default: 'main' },
    only: { type: 'string' },
  },
});

const USER_AGENT = 'jakartaee-tutorial-vscode-data-generator';

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    throw new Error(`GET ${url}: ${res.status} ${res.statusText}`);
  }
  return res.text();
}

async function generateToc(): Promise<void> {
  const baseUrl = values['base-url']!;
  console.log(`Reading table of contents from ${baseUrl}`);
  const toc = await fetchToc(baseUrl, fetchText, (done, total) => {
    process.stdout.write(`\r  pages: ${done}/${total}`);
  });
  process.stdout.write('\n');
  await writeFile(new URL('../resources/toc.json', import.meta.url), `${JSON.stringify(toc, null, 2)}\n`);
  console.log('Wrote resources/toc.json');
}

async function generateExamples(): Promise<void> {
  const repository = values.repository!;
  const branch = values.branch!;
  const match = /github\.com\/([^/]+)\/([^/.]+)/.exec(repository);
  if (!match) {
    throw new Error(`Not a GitHub repository: ${repository}`);
  }
  const api = `https://api.github.com/repos/${match[1]}/${match[2]}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  console.log(`Reading examples from ${api}`);
  const headers: Record<string, string> = { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(api, { headers });
  if (!res.ok) {
    throw new Error(`GET ${api}: ${res.status} ${res.statusText}`);
  }
  const tree = (await res.json()) as { truncated: boolean; tree: { path: string; type: string }[] };
  if (tree.truncated) {
    throw new Error('The repository tree was truncated by the GitHub API.');
  }
  const catalog: ExampleCatalog = {
    repository,
    branch,
    generated: new Date().toISOString(),
    categories: buildCatalog(tree.tree.filter((e) => e.type === 'blob').map((e) => e.path)),
  };
  await writeFile(new URL('../resources/examples.json', import.meta.url), `${JSON.stringify(catalog, null, 2)}\n`);
  const count = catalog.categories.reduce((n, c) => n + c.examples.length, 0);
  console.log(`Wrote resources/examples.json (${catalog.categories.length} categories, ${count} examples)`);
}

if (!values.only || values.only === 'toc') {
  await generateToc();
}
if (!values.only || values.only === 'examples') {
  await generateExamples();
}
