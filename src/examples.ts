/**
 * Catalog of the tutorial examples in the examples repository. No dependency
 * on the vscode API.
 */

export interface Example {
  name: string;
  /** Path of the Maven project relative to the repository root. */
  path: string;
}

export interface ExampleCategory {
  title: string;
  /** Path of the category folder relative to the repository root. */
  path: string;
  examples: Example[];
}

export interface ExampleCatalog {
  repository: string;
  branch: string;
  generated: string;
  categories: ExampleCategory[];
}

/** Folder of the repository that holds the tutorial examples. */
export const TUTORIAL_ROOT = 'tutorial';

/** Folders under the tutorial root that only group other categories. */
const NESTED_CATEGORY_FOLDERS = new Set(['web']);

/** Folders under the tutorial root that hold no runnable examples. */
const IGNORED_FOLDERS = new Set(['archetypes']);

const CATEGORY_TITLES: Record<string, string> = {
  batch: 'Jakarta Batch',
  'case-studies': 'Case Studies',
  cdi: 'Jakarta Contexts and Dependency Injection',
  concurrency: 'Jakarta Concurrency',
  connectors: 'Jakarta Connectors',
  ejb: 'Jakarta Enterprise Beans',
  jaxrs: 'Jakarta RESTful Web Services',
  jaxws: 'Jakarta XML Web Services',
  jms: 'Jakarta Messaging',
  persistence: 'Jakarta Persistence',
  security: 'Jakarta Security',
  'web/faces': 'Jakarta Faces',
  'web/jsonb': 'Jakarta JSON Binding',
  'web/jsonp': 'Jakarta JSON Processing',
  'web/servlet': 'Jakarta Servlet',
  'web/websocket': 'Jakarta WebSocket',
};

export function categoryTitle(relativePath: string): string {
  return (
    CATEGORY_TITLES[relativePath] ??
    relativePath
      .split('/')
      .pop()!
      .split(/[-_]/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}

/**
 * Builds the catalog from the paths of all `pom.xml` files in the repository.
 * A category is a folder directly under `tutorial/` (or under a nested
 * category folder such as `tutorial/web/`); an example is a Maven project
 * directly inside a category.
 */
export function buildCatalog(pomPaths: string[]): ExampleCategory[] {
  const projectDirs = new Set(
    pomPaths
      .filter((p) => p.startsWith(`${TUTORIAL_ROOT}/`) && p.endsWith('/pom.xml'))
      .map((p) => p.slice(TUTORIAL_ROOT.length + 1, -'/pom.xml'.length)),
  );
  const categories = new Map<string, Example[]>();
  for (const dir of projectDirs) {
    const parts = dir.split('/');
    let category: string;
    let name: string;
    if (NESTED_CATEGORY_FOLDERS.has(parts[0])) {
      if (parts.length !== 3) {
        continue;
      }
      category = `${parts[0]}/${parts[1]}`;
      name = parts[2];
    } else {
      if (parts.length !== 2 || IGNORED_FOLDERS.has(parts[0])) {
        continue;
      }
      category = parts[0];
      name = parts[1];
    }
    if (!categories.has(category)) {
      categories.set(category, []);
    }
    categories.get(category)!.push({ name, path: `${TUTORIAL_ROOT}/${dir}` });
  }
  return [...categories.entries()]
    .map(([path, examples]) => ({
      title: categoryTitle(path),
      path: `${TUTORIAL_ROOT}/${path}`,
      examples: examples.sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}

/** URL of a folder of the repository on GitHub. */
export function browseUrl(repository: string, branch: string, path: string): string {
  const repo = repository.replace(/\.git$/, '').replace(/\/$/, '');
  return `${repo}/tree/${encodeURIComponent(branch)}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

export function isCatalog(value: unknown): value is ExampleCatalog {
  const v = value as ExampleCatalog;
  return typeof v === 'object' && v !== null && Array.isArray(v.categories);
}
