/** Client-safe helpers for working with the flat folder list. */
export type FlatFolder = {
  id: string;
  name: string;
  parentId: string | null;
  position: number;
  topicCount: number;
};

export type TreeNode = FlatFolder & { children: TreeNode[] };

export function buildTree(folders: FlatFolder[]): TreeNode[] {
  const nodes = new Map<string, TreeNode>(folders.map((f) => [f.id, { ...f, children: [] }]));
  const roots: TreeNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parentId ? nodes.get(node.parentId) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: TreeNode[]) => {
    list.sort((a, b) => a.position - b.position);
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

export function ancestorIds(folders: FlatFolder[], id: string | null | undefined): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out: string[] = [];
  let cur = id ? byId.get(id) : undefined;
  let guard = 0;
  while (cur?.parentId && guard++ < 1000) {
    out.push(cur.parentId);
    cur = byId.get(cur.parentId);
  }
  return out;
}

export function descendantIds(folders: FlatFolder[], id: string): Set<string> {
  const children = new Map<string | null, string[]>();
  for (const f of folders) {
    const list = children.get(f.parentId) ?? [];
    list.push(f.id);
    children.set(f.parentId, list);
  }
  const out = new Set<string>();
  const stack = [...(children.get(id) ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (out.has(next)) continue;
    out.add(next);
    stack.push(...(children.get(next) ?? []));
  }
  return out;
}

/** Depth-first flattened list with depth, for pickers. */
export function flattenTree(tree: TreeNode[], depth = 0): (TreeNode & { depth: number })[] {
  return tree.flatMap((n) => [{ ...n, depth }, ...flattenTree(n.children, depth + 1)]);
}
