/**
 * Script running inside the tutorial reader webview. Bundled separately for the
 * browser; it talks to the extension only through postMessage.
 */
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import plaintext from 'highlight.js/lib/languages/plaintext';
import properties from 'highlight.js/lib/languages/properties';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): State | undefined;
  setState(state: State): void;
}

interface State {
  url?: string;
  scrollY?: number;
}

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

for (const [name, language] of Object.entries({
  bash,
  css,
  ini,
  java,
  javascript,
  json,
  plaintext,
  properties,
  shell,
  sql,
  xml,
  yaml,
})) {
  hljs.registerLanguage(name, language);
}
hljs.registerAliases(['text', 'txt', 'none'], { languageName: 'plaintext' });
hljs.registerAliases(['sh', 'zsh', 'cmd', 'bat'], { languageName: 'bash' });
hljs.registerAliases(['html', 'xhtml', 'jsp', 'facelets'], { languageName: 'xml' });
hljs.registerAliases(['jpql', 'jpa'], { languageName: 'sql' });

const url = document.body.dataset.url ?? '';
const fragment = document.body.dataset.fragment ?? '';
const previous = vscode.getState();

function highlight(): void {
  for (const code of document.querySelectorAll<HTMLElement>('pre code')) {
    const language =
      code.dataset.lang ??
      [...code.classList].find((c) => c.startsWith('language-'))?.slice('language-'.length);
    if (!language || !hljs.getLanguage(language)) {
      continue;
    }
    // Highlight each run of text separately so that markup inside the block, such
    // as callout markers (<b class="conum">), is preserved.
    for (const node of [...code.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent) {
        const span = document.createElement('span');
        span.innerHTML = hljs.highlight(node.textContent, { language, ignoreIllegals: true }).value;
        node.replaceWith(span);
      }
    }
    code.classList.add('hljs');
  }
}

function copyText(pre: HTMLElement): string {
  const clone = pre.cloneNode(true) as HTMLElement;
  for (const el of clone.querySelectorAll('.conum, .conum + b')) {
    el.remove();
  }
  return (clone.textContent ?? '').replace(/[ \t]+$/gm, '');
}

function addCopyButtons(): void {
  for (const pre of document.querySelectorAll<HTMLElement>('.listingblock pre, .literalblock pre')) {
    const container = pre.parentElement;
    if (!container) {
      continue;
    }
    container.classList.add('has-copy');
    const button = document.createElement('button');
    button.className = 'copy';
    button.type = 'button';
    button.textContent = 'Copy';
    button.title = 'Copy to clipboard';
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(copyText(pre));
        button.textContent = 'Copied';
      } catch {
        button.textContent = 'Failed';
      }
      setTimeout(() => (button.textContent = 'Copy'), 1500);
    });
    container.appendChild(button);
  }
}

function scrollToId(id: string | undefined): void {
  if (!id) {
    window.scrollTo(0, 0);
    return;
  }
  let target: HTMLElement | null = null;
  try {
    target = document.getElementById(decodeURIComponent(id));
  } catch {
    target = document.getElementById(id);
  }
  if (target) {
    target.scrollIntoView({ block: 'start' });
    target.classList.add('flash');
    setTimeout(() => target?.classList.remove('flash'), 1200);
  }
}

function saveState(): void {
  vscode.setState({ url, scrollY: window.scrollY });
}

document.addEventListener('click', (event) => {
  const anchor = (event.target as Element | null)?.closest('a');
  if (!anchor) {
    return;
  }
  const command = anchor.dataset.command;
  if (command) {
    event.preventDefault();
    vscode.postMessage({ type: 'command', command });
    return;
  }
  const href = anchor.getAttribute('href');
  if (!href) {
    return;
  }
  event.preventDefault();
  if (href.startsWith('#')) {
    scrollToId(href.slice(1));
  } else {
    vscode.postMessage({ type: 'navigate', href: anchor.href });
  }
});

document.addEventListener('keydown', (event) => {
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    if (event.key === 'ArrowLeft') {
      vscode.postMessage({ type: 'command', command: 'back' });
    } else if (event.key === 'ArrowRight') {
      vscode.postMessage({ type: 'command', command: 'forward' });
    }
  }
});

document.addEventListener('mouseup', (event) => {
  if (event.button === 3) {
    vscode.postMessage({ type: 'command', command: 'back' });
  } else if (event.button === 4) {
    vscode.postMessage({ type: 'command', command: 'forward' });
  }
});

window.addEventListener('message', (event: MessageEvent<{ type: string; id?: string }>) => {
  if (event.data?.type === 'scrollTo') {
    scrollToId(event.data.id);
  }
});

let scrollTimer: number | undefined;
window.addEventListener('scroll', () => {
  window.clearTimeout(scrollTimer);
  scrollTimer = window.setTimeout(saveState, 200);
});

highlight();
addCopyButtons();
if (fragment) {
  scrollToId(fragment);
} else if (previous?.url === url && previous.scrollY) {
  window.scrollTo(0, previous.scrollY);
}
saveState();
