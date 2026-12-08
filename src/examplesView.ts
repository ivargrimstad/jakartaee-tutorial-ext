import { spawn } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { browseUrl, TUTORIAL_ROOT, type Example, type ExampleCatalog, type ExampleCategory } from './examples.ts';

const CLONED_CONTEXT = 'jakartaee.tutorial.examplesCloned';

type ExampleNode =
  | { kind: 'clone' }
  | { kind: 'category'; category: ExampleCategory }
  | { kind: 'example'; example: Example; category: ExampleCategory };

function config() {
  return vscode.workspace.getConfiguration('jakartaee.tutorial');
}

/** Whether a folder looks like a clone of the examples repository. */
export function isExamplesClone(folder: string): boolean {
  try {
    return statSync(path.join(folder, TUTORIAL_ROOT)).isDirectory();
  } catch {
    return false;
  }
}

export class ExamplesTreeProvider implements vscode.TreeDataProvider<ExampleNode>, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<ExampleNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;
  private readonly disposables: vscode.Disposable[] = [];
  private localRoot: string | undefined;
  private readonly catalog: ExampleCatalog;

  constructor(catalog: ExampleCatalog) {
    this.catalog = catalog;
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('jakartaee.tutorial')) {
          this.refresh();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.refresh()),
    );
    this.refresh();
  }

  dispose(): void {
    this.changed.dispose();
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /** Local clone of the examples: the configured path, or an open workspace folder that is a clone. */
  get root(): string | undefined {
    return this.localRoot;
  }

  get repository(): string {
    return config().get<string>('examplesRepository') || this.catalog.repository;
  }

  get branch(): string {
    return config().get<string>('examplesBranch') || this.catalog.branch;
  }

  refresh(): void {
    const configured = config().get<string>('examplesPath')?.trim();
    if (configured && isExamplesClone(configured)) {
      this.localRoot = configured;
    } else {
      this.localRoot = vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath).find(isExamplesClone);
    }
    void vscode.commands.executeCommand('setContext', CLONED_CONTEXT, this.localRoot !== undefined);
    this.changed.fire(undefined);
  }

  /** Local folder of an example, if the examples have been cloned. */
  localPath(example: Example): string | undefined {
    return this.localRoot ? path.join(this.localRoot, ...example.path.split('/')) : undefined;
  }

  getChildren(node?: ExampleNode): ExampleNode[] {
    if (!node) {
      const categories = this.catalog.categories.map((category): ExampleNode => ({ kind: 'category', category }));
      return this.localRoot ? categories : [{ kind: 'clone' }, ...categories];
    }
    if (node.kind === 'category') {
      return node.category.examples.map((example) => ({ kind: 'example', example, category: node.category }));
    }
    return [];
  }

  getTreeItem(node: ExampleNode): vscode.TreeItem {
    switch (node.kind) {
      case 'clone': {
        const item = new vscode.TreeItem('Clone the examples to open and build them…');
        item.iconPath = new vscode.ThemeIcon('repo-clone');
        item.tooltip = `Clone ${this.repository}`;
        item.command = { command: 'jakartaee.tutorial.cloneExamples', title: 'Clone Tutorial Examples' };
        return item;
      }
      case 'category': {
        const item = new vscode.TreeItem(node.category.title, vscode.TreeItemCollapsibleState.Collapsed);
        item.id = `category:${node.category.path}`;
        item.description = `${node.category.examples.length}`;
        item.tooltip = node.category.path;
        item.iconPath = new vscode.ThemeIcon('symbol-folder');
        item.contextValue = 'category';
        return item;
      }
      case 'example': {
        const local = this.localPath(node.example);
        const present = local !== undefined && existsSync(local);
        const item = new vscode.TreeItem(node.example.name, vscode.TreeItemCollapsibleState.None);
        item.id = `example:${node.example.path}`;
        item.contextValue = 'example';
        item.iconPath = new vscode.ThemeIcon(present ? 'package' : 'cloud');
        item.description = present ? undefined : this.localRoot ? 'missing in clone' : undefined;
        item.tooltip = new vscode.MarkdownString(
          `**${node.example.name}**  \n${node.category.title}  \n\`${present ? local : node.example.path}\``,
        );
        if (present) {
          item.resourceUri = vscode.Uri.file(local);
        }
        return item;
      }
    }
  }
}

/** Registers the commands that work with the examples. */
export function registerExampleCommands(provider: ExamplesTreeProvider): vscode.Disposable[] {
  const exampleArg = (node: ExampleNode | undefined): Example | undefined =>
    node?.kind === 'example' ? node.example : undefined;

  /** Local folder of an example, offering to clone the examples first if needed. */
  const requireLocal = async (example: Example): Promise<string | undefined> => {
    let local = provider.localPath(example);
    if (!local) {
      const choice = await vscode.window.showInformationMessage(
        'The tutorial examples are not on this machine yet.',
        'Clone Examples',
        'Use Existing Clone',
        'Browse on GitHub',
      );
      if (choice === 'Clone Examples') {
        await cloneExamples(provider, false);
      } else if (choice === 'Use Existing Clone') {
        await locateExamples(provider);
      } else if (choice === 'Browse on GitHub') {
        await vscode.env.openExternal(vscode.Uri.parse(browseUrl(provider.repository, provider.branch, example.path)));
        return undefined;
      }
      local = provider.localPath(example);
    }
    if (local && !existsSync(local)) {
      void vscode.window.showWarningMessage(`${example.path} does not exist in ${provider.root}. Pull the latest changes and try again.`);
      return undefined;
    }
    return local;
  };

  return [
    vscode.commands.registerCommand('jakartaee.tutorial.cloneExamples', () => cloneExamples(provider, true)),
    vscode.commands.registerCommand('jakartaee.tutorial.locateExamples', () => locateExamples(provider)),
    vscode.commands.registerCommand('jakartaee.tutorial.openExample', async (node?: ExampleNode) => {
      const example = exampleArg(node);
      const local = example && (await requireLocal(example));
      if (local) {
        await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(local), { forceNewWindow: true });
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.addExampleToWorkspace', async (node?: ExampleNode) => {
      const example = exampleArg(node);
      const local = example && (await requireLocal(example));
      if (local) {
        const uri = vscode.Uri.file(local);
        if (vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath === local) {
          void vscode.window.showInformationMessage(`${example.name} is already in the workspace.`);
          return;
        }
        const index = vscode.workspace.workspaceFolders?.length ?? 0;
        vscode.workspace.updateWorkspaceFolders(index, 0, { uri, name: example.name });
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.buildExample', async (node?: ExampleNode) => {
      const example = exampleArg(node);
      const local = example && (await requireLocal(example));
      if (local) {
        const goals = config().get<string>('mavenGoals') || 'clean install';
        const terminal = vscode.window.createTerminal({ name: `Maven: ${example.name}`, cwd: local });
        terminal.show();
        terminal.sendText(`mvn ${goals}`);
      }
    }),
    vscode.commands.registerCommand('jakartaee.tutorial.browseExample', async (node?: ExampleNode) => {
      const example = exampleArg(node);
      if (example) {
        await vscode.env.openExternal(vscode.Uri.parse(browseUrl(provider.repository, provider.branch, example.path)));
      }
    }),
  ];
}

async function saveExamplesPath(provider: ExamplesTreeProvider, folder: string): Promise<void> {
  await config().update('examplesPath', folder, vscode.ConfigurationTarget.Global);
  provider.refresh();
}

async function offerToOpen(folder: string): Promise<void> {
  const choice = await vscode.window.showInformationMessage(
    `The tutorial examples are in ${folder}.`,
    'Open Folder',
    'Add to Workspace',
  );
  const uri = vscode.Uri.file(folder);
  if (choice === 'Open Folder') {
    await vscode.commands.executeCommand('vscode.openFolder', uri, { forceNewWindow: true });
  } else if (choice === 'Add to Workspace') {
    vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, { uri });
  }
}

async function locateExamples(provider: ExamplesTreeProvider): Promise<void> {
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Use This Clone',
    title: 'Select your clone of the Jakarta EE examples repository',
  });
  const folder = picked?.[0]?.fsPath;
  if (!folder) {
    return;
  }
  if (!isExamplesClone(folder)) {
    void vscode.window.showErrorMessage(`${folder} does not contain a '${TUTORIAL_ROOT}' folder. Select the root of the examples repository.`);
    return;
  }
  await saveExamplesPath(provider, folder);
  void vscode.window.showInformationMessage(`Using the tutorial examples in ${folder}.`);
}

async function cloneExamples(provider: ExamplesTreeProvider, offerOpen: boolean): Promise<void> {
  const repository = provider.repository;
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Clone Here',
    title: `Choose where to clone ${repository}`,
  });
  const parent = picked?.[0]?.fsPath;
  if (!parent) {
    return;
  }
  const name = repository.replace(/\.git$/, '').replace(/\/$/, '').split('/').pop() || 'jakartaee-examples';
  const target = path.join(parent, name);

  if (existsSync(target)) {
    if (isExamplesClone(target)) {
      const use = await vscode.window.showInformationMessage(
        `${target} already exists and looks like a clone of the examples.`,
        'Use It',
      );
      if (use) {
        await saveExamplesPath(provider, target);
        if (offerOpen) {
          await offerToOpen(target);
        }
      }
    } else {
      void vscode.window.showErrorMessage(`${target} already exists. Choose another folder.`);
    }
    return;
  }

  const ok = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: `Cloning ${name}`, cancellable: true },
    (progress, token) => runGitClone(repository, provider.branch, target, progress, token),
  );
  if (ok) {
    await saveExamplesPath(provider, target);
    if (offerOpen) {
      await offerToOpen(target);
    }
  }
}

function runGitClone(
  repository: string,
  branch: string,
  target: string,
  progress: vscode.Progress<{ message?: string; increment?: number }>,
  token: vscode.CancellationToken,
): Promise<boolean> {
  const git = vscode.workspace.getConfiguration('git').get<string | string[]>('path');
  const gitPath = (Array.isArray(git) ? git[0] : git) || 'git';
  return new Promise((resolve) => {
    const child = spawn(gitPath, ['clone', '--progress', '--branch', branch, repository, target], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let output = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      output = (output + chunk).slice(-4000);
      const line = chunk.split(/[\r\n]/).filter((l) => l.trim()).pop();
      if (line) {
        progress.report({ message: line.trim() });
      }
    });
    token.onCancellationRequested(() => child.kill());
    child.on('error', (err: NodeJS.ErrnoException) => {
      void vscode.window.showErrorMessage(
        err.code === 'ENOENT'
          ? 'Git was not found. Install Git, or set "git.path", and try again.'
          : `Could not run git: ${err.message}`,
      );
      resolve(false);
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve(true);
      } else {
        if (!token.isCancellationRequested) {
          const last = output.split(/[\r\n]/).filter((l) => l.trim()).slice(-3).join(' ');
          void vscode.window.showErrorMessage(`git clone failed: ${last || `exit code ${code}`}`);
        }
        resolve(false);
      }
    });
  });
}
