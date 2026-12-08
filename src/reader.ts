import * as vscode from 'vscode';
import { extractPage, isTutorialUrl, normalizePageUrl, type TutorialPage } from './content.ts';
import { allPages, type Toc } from './toc.ts';

const VIEW_TYPE = 'jakartaee.tutorial.reader';
const FETCH_TIMEOUT_MS = 20_000;
const CACHE_SIZE = 30;

interface ReaderState {
  url?: string;
}

type WebviewMessage =
  | { type: 'navigate'; href: string }
  | { type: 'command'; command: 'back' | 'forward' | 'reload' | 'openInBrowser' | 'search' | 'edit' };

interface Neighbour {
  url: string;
  title: string;
}

/** Shows tutorial pages in a single, reusable webview panel with its own history. */
export class TutorialReader implements vscode.Disposable {
  static readonly viewType = VIEW_TYPE;

  private panel: vscode.WebviewPanel | undefined;
  private readonly history: string[] = [];
  private position = -1;
  private readonly cache = new Map<string, TutorialPage>();
  private page: TutorialPage | undefined;
  private loading: AbortController | undefined;
  private readonly pageShown = new vscode.EventEmitter<string>();
  private readonly disposables: vscode.Disposable[] = [];

  /** Fires with the absolute URL (without fragment) of every page shown. */
  readonly onDidShowPage = this.pageShown.event;

  private readonly extensionUri: vscode.Uri;
  private readonly baseUrl: () => string;
  private readonly toc: () => Toc;

  constructor(extensionUri: vscode.Uri, baseUrl: () => string, toc: () => Toc) {
    this.extensionUri = extensionUri;
    this.baseUrl = baseUrl;
    this.toc = toc;
  }

  dispose(): void {
    this.loading?.abort();
    this.panel?.dispose();
    this.pageShown.dispose();
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** Absolute URL of the page on screen, including the fragment the reader was opened at. */
  get currentUrl(): string | undefined {
    return this.history[this.position];
  }

  get editUrl(): string | undefined {
    return this.page?.editUrl;
  }

  /** Resolves a path relative to the tutorial base URL. */
  resolve(path: string): string {
    return new URL(path, this.baseUrl()).toString();
  }

  /** Path of a tutorial URL relative to the base URL, without fragment. */
  relativePath(url: string): string | undefined {
    const base = this.baseUrl();
    const page = normalizePageUrl(url);
    return page.startsWith(base) ? page.slice(base.length) : undefined;
  }

  /** Opens a tutorial page (absolute URL or path relative to the base URL). */
  async open(target: string): Promise<void> {
    const url = /^https?:/i.test(target) ? target : this.resolve(target);
    this.history.splice(this.position + 1);
    if (this.history[this.position] !== url) {
      this.history.push(url);
      this.position = this.history.length - 1;
    }
    await this.render(url);
  }

  async back(): Promise<void> {
    if (this.position > 0) {
      this.position--;
      await this.render(this.history[this.position]);
    }
  }

  async forward(): Promise<void> {
    if (this.position < this.history.length - 1) {
      this.position++;
      await this.render(this.history[this.position]);
    }
  }

  async reload(): Promise<void> {
    const url = this.currentUrl;
    if (url) {
      this.cache.delete(normalizePageUrl(url));
      await this.render(url, true);
    }
  }

  /** Re-attaches a panel restored by VS Code after a window reload. */
  async restore(panel: vscode.WebviewPanel, state: ReaderState | undefined): Promise<void> {
    if (this.panel && this.panel !== panel) {
      // Only one reader is kept; a second restored panel is closed.
      panel.dispose();
      return;
    }
    panel.webview.options = this.webviewOptions();
    this.attach(panel);
    await this.open(state?.url && isTutorialUrl(state.url, this.baseUrl()) ? state.url : this.resolve(this.toc().home.path));
  }

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) {
      if (!this.panel.visible) {
        this.panel.reveal(undefined, true);
      }
      return this.panel;
    }
    const panel = vscode.window.createWebviewPanel(
      VIEW_TYPE,
      'Jakarta EE Tutorial',
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { ...this.webviewOptions(), enableFindWidget: true },
    );
    this.attach(panel);
    return panel;
  }

  private webviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      enableCommandUris: false,
      localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, 'media'), vscode.Uri.joinPath(this.extensionUri, 'dist')],
    };
  }

  private attach(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
    this.disposables.push(
      panel.webview.onDidReceiveMessage((m: WebviewMessage) => this.onMessage(m)),
      panel.onDidDispose(() => {
        this.panel = undefined;
        this.page = undefined;
        this.loading?.abort();
      }),
    );
  }

  private async onMessage(message: WebviewMessage): Promise<void> {
    if (message.type === 'navigate') {
      await this.navigate(message.href);
      return;
    }
    switch (message.command) {
      case 'back':
        return this.back();
      case 'forward':
        return this.forward();
      case 'reload':
        return this.reload();
      case 'search':
        await vscode.commands.executeCommand('jakartaee.tutorial.search');
        return;
      case 'edit':
        if (this.page?.editUrl) {
          await vscode.env.openExternal(vscode.Uri.parse(this.page.editUrl));
        }
        return;
      case 'openInBrowser':
        if (this.currentUrl) {
          await vscode.env.openExternal(vscode.Uri.parse(this.currentUrl));
        }
        return;
    }
  }

  /** Follows a link clicked in the reader. */
  private async navigate(href: string): Promise<void> {
    let url: URL;
    try {
      url = new URL(href);
    } catch {
      return;
    }
    if (isTutorialUrl(url.toString(), this.baseUrl())) {
      await this.open(url.toString());
    } else if (['http:', 'https:', 'mailto:'].includes(url.protocol)) {
      await vscode.env.openExternal(vscode.Uri.parse(url.toString()));
    }
  }

  private async render(url: string, force = false): Promise<void> {
    const panel = this.ensurePanel();
    const pageUrl = normalizePageUrl(url);
    const fragment = new URL(url).hash.slice(1);

    // Same page, different section: just scroll.
    if (!force && this.page && this.page.url === pageUrl) {
      await panel.webview.postMessage({ type: 'scrollTo', id: fragment || undefined });
      return;
    }

    this.loading?.abort();
    const controller = new AbortController();
    this.loading = controller;

    let page = this.cache.get(pageUrl);
    if (!page) {
      panel.title = 'Loading…';
      panel.webview.html = this.html(panel.webview, { kind: 'loading', url: pageUrl });
      try {
        page = await this.fetchPage(pageUrl, controller.signal);
      } catch (err) {
        if (controller.signal.aborted && this.loading !== controller) {
          return; // Superseded by another navigation.
        }
        panel.title = 'Jakarta EE Tutorial';
        panel.webview.html = this.html(panel.webview, {
          kind: 'error',
          url: pageUrl,
          message: err instanceof Error ? err.message : String(err),
        });
        this.page = undefined;
        return;
      }
      if (this.loading !== controller) {
        return;
      }
      this.remember(page);
    }

    this.page = page;
    panel.title = page.title;
    panel.webview.html = this.html(panel.webview, { kind: 'page', page, fragment });
    this.pageShown.fire(page.url);
  }

  private remember(page: TutorialPage): void {
    this.cache.set(page.url, page);
    if (this.cache.size > CACHE_SIZE) {
      this.cache.delete(this.cache.keys().next().value!);
    }
  }

  private async fetchPage(url: string, signal: AbortSignal): Promise<TutorialPage> {
    const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const res = await fetch(url, {
      signal: AbortSignal.any([signal, timeout]),
      headers: { Accept: 'text/html' },
    });
    if (!res.ok) {
      throw new Error(`The page could not be loaded (HTTP ${res.status} ${res.statusText}).`);
    }
    // Follow redirects to keep relative links correct.
    return extractPage(await res.text(), res.url || url);
  }

  /** Previous and next page in reading order of the table of contents. */
  private neighbours(pageUrl: string): { previous?: Neighbour; next?: Neighbour; trail: string[] } {
    const path = this.relativePath(pageUrl);
    const toc = this.toc();
    const pages = allPages(toc);
    const index = pages.findIndex((p) => p.path === path);
    if (index < 0) {
      return { trail: [] };
    }
    const link = (i: number) => (pages[i] ? { url: this.resolve(pages[i].path), title: pages[i].title } : undefined);
    return { previous: link(index - 1), next: link(index + 1), trail: this.trail(toc, path!) };
  }

  private trail(toc: Toc, path: string): string[] {
    const search = (entries: Toc['entries'], trail: string[]): string[] | undefined => {
      for (const e of entries) {
        if (e.kind === 'page' && e.path === path) {
          return trail;
        }
        if (e.kind === 'group') {
          const found = search(e.children, [...trail, e.title]);
          if (found) {
            return found;
          }
        }
      }
      return undefined;
    };
    return search(toc.entries, []) ?? [];
  }

  private html(
    webview: vscode.Webview,
    view:
      | { kind: 'loading'; url: string }
      | { kind: 'error'; url: string; message: string }
      | { kind: 'page'; page: TutorialPage; fragment: string },
  ): string {
    const nonce = createNonce();
    const media = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', file));
    const script = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js'));
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} https: data:`,
      `style-src ${webview.cspSource}`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');

    let body: string;
    let url: string;
    let fragment = '';
    if (view.kind === 'loading') {
      url = view.url;
      body = `<div class="status"><div class="spinner" aria-hidden="true"></div><p>Loading ${escape(url)}</p></div>`;
    } else if (view.kind === 'error') {
      url = view.url;
      body = `<div class="status error">
  <h1>Unable to load this page</h1>
  <p>${escape(view.message)}</p>
  <p class="muted">${escape(url)}</p>
  <p class="actions">
    <a href="#" data-command="reload" class="button">Try Again</a>
    <a href="#" data-command="openInBrowser" class="button secondary">Open in Browser</a>
  </p>
</div>`;
    } else {
      const { page } = view;
      url = page.url;
      fragment = view.fragment;
      const { previous, next, trail } = this.neighbours(page.url);
      const breadcrumb = trail.length
        ? `<nav class="breadcrumb" aria-label="Breadcrumb">${trail.map((t) => `<span>${escape(t)}</span>`).join('<span class="sep">›</span>')}</nav>`
        : '';
      const pager =
        previous || next
          ? `<nav class="pager" aria-label="Pages">
  ${previous ? `<a class="prev" href="${escape(previous.url)}"><span class="label">Previous</span><span class="title">${escape(previous.title)}</span></a>` : '<span></span>'}
  ${next ? `<a class="next" href="${escape(next.url)}"><span class="label">Next</span><span class="title">${escape(next.title)}</span></a>` : '<span></span>'}
</nav>`
          : '';
      const footer = `<footer class="page-footer">
  <a href="#" data-command="openInBrowser">Open in browser</a>
  ${page.editUrl ? '<a href="#" data-command="edit">Edit this page on GitHub</a>' : ''}
</footer>`;
      body = `${breadcrumb}<main class="doc">${page.html}</main>${pager}${footer}`;
    }

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${media('reader.css')}">
<title>Jakarta EE Tutorial</title>
</head>
<body data-url="${escape(url)}" data-fragment="${escape(fragment)}">
${body}
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}

export function registerReaderSerializer(reader: TutorialReader): vscode.Disposable {
  return vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
    deserializeWebviewPanel: (panel, state: ReaderState | undefined) => reader.restore(panel, state),
  });
}

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function createNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let nonce = '';
  for (let i = 0; i < 32; i++) {
    nonce += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return nonce;
}
