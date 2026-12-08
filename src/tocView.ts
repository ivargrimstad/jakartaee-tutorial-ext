import * as vscode from 'vscode';
import type { Toc, TocEntry, TocGroup, TocPage, TocSection } from './toc.ts';

export type TocNode =
  | { kind: 'group'; group: TocGroup; parent?: TocNode; id: string }
  | { kind: 'page'; page: TocPage; parent?: TocNode; id: string }
  | { kind: 'section'; page: TocPage; section: TocSection; parent: TocNode; id: string };

/** Relative path of the page or section a node opens. */
export function nodePath(node: TocNode): string | undefined {
  switch (node.kind) {
    case 'page':
      return node.page.path;
    case 'section':
      return `${node.page.path}#${node.section.id}`;
    default:
      return undefined;
  }
}

export class TocTreeProvider implements vscode.TreeDataProvider<TocNode> {
  private readonly changed = new vscode.EventEmitter<TocNode | undefined>();
  readonly onDidChangeTreeData = this.changed.event;

  private roots: TocNode[] = [];
  private readonly children = new Map<TocNode, TocNode[]>();
  private readonly byPath = new Map<string, TocNode>();

  constructor(toc: Toc) {
    this.setToc(toc);
  }

  setToc(toc: Toc): void {
    this.children.clear();
    this.byPath.clear();
    const home = this.pageNode(toc.home, undefined, 'home');
    this.roots = [home, ...this.entryNodes(toc.entries, undefined, '')];
    this.changed.fire(undefined);
  }

  /** The page node for a relative page path, if the page is in the table of contents. */
  findPage(path: string): TocNode | undefined {
    return this.byPath.get(path);
  }

  private entryNodes(entries: TocEntry[], parent: TocNode | undefined, prefix: string): TocNode[] {
    return entries.map((entry, i) => {
      const id = `${prefix}/${i}`;
      if (entry.kind === 'page') {
        return this.pageNode(entry, parent, id);
      }
      const node: TocNode = { kind: 'group', group: entry, parent, id };
      this.children.set(node, this.entryNodes(entry.children, node, id));
      return node;
    });
  }

  private pageNode(page: TocPage, parent: TocNode | undefined, id: string): TocNode {
    const node: TocNode = { kind: 'page', page, parent, id };
    this.children.set(
      node,
      page.sections.map((section) => ({ kind: 'section', page, section, parent: node, id: `${id}#${section.id}` })),
    );
    if (!this.byPath.has(page.path)) {
      this.byPath.set(page.path, node);
    }
    return node;
  }

  getChildren(node?: TocNode): TocNode[] {
    return node ? (this.children.get(node) ?? []) : this.roots;
  }

  getParent(node: TocNode): TocNode | undefined {
    return node.parent;
  }

  getTreeItem(node: TocNode): vscode.TreeItem {
    const hasChildren = (this.children.get(node)?.length ?? 0) > 0;
    switch (node.kind) {
      case 'group': {
        const item = new vscode.TreeItem(node.group.title, vscode.TreeItemCollapsibleState.Collapsed);
        item.id = node.id;
        item.contextValue = 'group';
        item.iconPath = new vscode.ThemeIcon(node.parent ? 'symbol-folder' : 'library');
        return item;
      }
      case 'page': {
        const item = new vscode.TreeItem(
          node.page.title,
          hasChildren ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
        );
        item.id = node.id;
        item.contextValue = 'page';
        item.iconPath = new vscode.ThemeIcon(node.id === 'home' ? 'home' : 'book');
        item.tooltip = node.page.title;
        item.command = { command: 'jakartaee.tutorial.openPage', title: 'Open Page', arguments: [node.page.path] };
        return item;
      }
      case 'section': {
        const item = new vscode.TreeItem(node.section.title, vscode.TreeItemCollapsibleState.None);
        item.id = node.id;
        item.contextValue = 'section';
        item.iconPath = new vscode.ThemeIcon('symbol-string');
        item.tooltip = `${node.page.title} › ${node.section.title}`;
        item.command = {
          command: 'jakartaee.tutorial.openPage',
          title: 'Open Section',
          arguments: [`${node.page.path}#${node.section.id}`],
        };
        return item;
      }
    }
  }
}
