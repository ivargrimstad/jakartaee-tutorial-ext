import { readFile } from 'node:fs/promises';
import * as vscode from 'vscode';
import { isCatalog, type ExampleCatalog } from './examples.ts';
import { ExamplesTreeProvider, registerExampleCommands } from './examplesView.ts';
import { registerReaderSerializer, TutorialReader } from './reader.ts';
import { fetchToc, flatten, isToc, type Toc } from './toc.ts';
import { nodePath, TocTreeProvider, type TocNode } from './tocView.ts';

const DEFAULT_BASE_URL = 'https://jakarta.ee/learn/docs/jakartaee-tutorial/current/';
const STARTER_URL = 'https://start.jakarta.ee/';
const STORED_TOC = 'toc.json';

interface StoredToc {
  baseUrl: string;
  toc: Toc;
}

function config() {
  return vscode.workspace.getConfiguration('jakartaee.tutorial');
}

function baseUrl(): string {
  const value = config().get<string>('baseUrl')?.trim() || DEFAULT_BASE_URL;
  return value.endsWith('/') ? value : `${value}/`;
}

async function readJson(uri: vscode.Uri): Promise<unknown> {
  return JSON.parse(await readFile(uri.fsPath, 'utf8'));
}

/** The table of contents refreshed by the user for the current base URL, or the one bundled with the extension. */
async function loadToc(context: vscode.ExtensionContext): Promise<Toc> {
  try {
    const stored = (await readJson(vscode.Uri.joinPath(context.globalStorageUri, STORED_TOC))) as StoredToc;
    if (stored.baseUrl === baseUrl() && isToc(stored.toc)) {
      return stored.toc;
    }
  } catch {
    // Nothing stored yet.
  }
  const bundled = await readJson(vscode.Uri.joinPath(context.extensionUri, 'resources', 'toc.json'));
  if (!isToc(bundled)) {
    throw new Error('The bundled table of contents is invalid.');
  }
  return bundled;
}

async function loadCatalog(context: vscode.ExtensionContext): Promise<ExampleCatalog> {
  const catalog = await readJson(vscode.Uri.joinPath(context.extensionUri, 'resources', 'examples.json'));
  if (!isCatalog(catalog)) {
    throw new Error('The bundled examples catalog is invalid.');
  }
  return catalog;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { Accept: 'text/html' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    throw new Error(`${url}: HTTP ${res.status}`);
  }
  return res.text();
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  let toc = await loadToc(context);
  const catalog = await loadCatalog(context);

  const reader = new TutorialReader(context.extensionUri, baseUrl, () => toc);
  const contents = new TocTreeProvider(toc);
  const contentsView = vscode.window.createTreeView('jakartaee.tutorial.contents', {
    treeDataProvider: contents,
    showCollapseAll: true,
  });
  const examples = new ExamplesTreeProvider(catalog);
  const examplesView = vscode.window.createTreeView('jakartaee.tutorial.examples', {
    treeDataProvider: examples,
    showCollapseAll: true,
  });

  /** Opens a page given as a path relative to the base URL, honouring the user's choice of viewer. */
  const openPage = async (target: string) => {
    const url = new URL(target, baseUrl()).toString();
    if (config().get<string>('openPagesIn') === 'browser') {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    } else {
      await reader.open(url);
    }
  };

  // Keep the selection in the Contents view in step with the page being read.
  reader.onDidShowPage((url) => {
    const path = reader.relativePath(url);
    const node = path !== undefined ? contents.findPage(path) : undefined;
    if (node && contentsView.visible) {
      void contentsView.reveal(node, { select: true, focus: false, expand: false });
    }
  });

  context.subscriptions.push(
    reader,
    registerReaderSerializer(reader),
    contentsView,
    examples,
    examplesView,
    ...registerExampleCommands(examples),

    vscode.commands.registerCommand('jakartaee.tutorial.open', () => openPage(toc.home.path)),
    vscode.commands.registerCommand('jakartaee.tutorial.openPage', (path?: string) => openPage(path ?? toc.home.path)),
    vscode.commands.registerCommand('jakartaee.tutorial.search', async () => {
      const items = flatten(toc).map((topic) => ({
        label: `${topic.isSection ? '$(symbol-string)' : '$(book)'} ${topic.title}`,
        description: topic.trail.join(' › '),
        path: topic.path,
      }));
      const picked = await vscode.window.showQuickPick(items, {
        title: toc.version ? `${toc.title} ${toc.version}` : toc.title,
        placeHolder: 'Search chapters and sections by title',
        matchOnDescription: true,
      });
      if (picked) {
        await openPage(picked.path);
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.openPageInBrowser', async (node?: TocNode) => {
      const path = node ? nodePath(node) : undefined;
      const url = path ? new URL(path, baseUrl()).toString() : (reader.currentUrl ?? new URL(toc.home.path, baseUrl()).toString());
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.back', () => reader.back()),
    vscode.commands.registerCommand('jakartaee.tutorial.forward', () => reader.forward()),
    vscode.commands.registerCommand('jakartaee.tutorial.reload', () => reader.reload()),
    vscode.commands.registerCommand('jakartaee.tutorial.editPage', async () => {
      if (reader.editUrl) {
        await vscode.env.openExternal(vscode.Uri.parse(reader.editUrl));
      } else {
        void vscode.window.showInformationMessage('This page has no source link.');
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.refreshContents', async () => {
      const url = baseUrl();
      try {
        const fresh = await vscode.window.withProgress(
          { location: { viewId: 'jakartaee.tutorial.contents' }, title: 'Refreshing table of contents' },
          (progress) => {
            let reported = 0;
            return fetchToc(url, fetchText, (done, total) => {
              const percent = Math.floor((done / total) * 100);
              progress.report({ increment: percent - reported });
              reported = percent;
            });
          },
        );
        toc = fresh;
        contents.setToc(fresh);
        await vscode.workspace.fs.createDirectory(context.globalStorageUri);
        const stored: StoredToc = { baseUrl: url, toc: fresh };
        await vscode.workspace.fs.writeFile(
          vscode.Uri.joinPath(context.globalStorageUri, STORED_TOC),
          new TextEncoder().encode(JSON.stringify(stored)),
        );
        void vscode.window.setStatusBarMessage(`Jakarta EE Tutorial: ${flatten(fresh).length} topics loaded`, 4000);
      } catch (err) {
        void vscode.window.showErrorMessage(
          `Could not refresh the table of contents from ${url}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.checkTools', () => {
      const terminal = vscode.window.createTerminal({ name: 'Jakarta EE: Check Tools' });
      terminal.show();
      terminal.sendText('java -version');
      terminal.sendText('mvn -version');
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.createProject', () =>
      vscode.env.openExternal(vscode.Uri.parse(STARTER_URL)),
    ),

    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration('jakartaee.tutorial.baseUrl')) {
        toc = await loadToc(context);
        contents.setToc(toc);
        const choice = await vscode.window.showInformationMessage(
          'The tutorial location changed. Refresh the table of contents to match it?',
          'Refresh',
        );
        if (choice) {
          await vscode.commands.executeCommand('jakartaee.tutorial.refreshContents');
        }
      }
    }),
  );
}

export function deactivate(): void {
  // Everything is disposed through the extension context.
}
