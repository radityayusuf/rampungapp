import type { Task } from '../types';

export interface EpicOption {
  task: Task;
  depth: number;
  /** Label berindentasi untuk <option> (hierarki multi-level). */
  label: string;
  /** Jalur penuh dari epic teratas sampai epic ini. */
  path: string;
}

/** Semua id leluhur epic (dari induk langsung ke akar), aman terhadap siklus. */
export function epicAncestorIds(tasks: Task[], epicId: string): string[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out: string[] = [];
  const seen = new Set<string>([epicId]);
  let cur = byId.get(epicId)?.epicId ?? '';
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    out.push(cur);
    cur = byId.get(cur)?.epicId ?? '';
  }
  return out;
}

/** Semua id turunan epic (anak, cucu, dst.), aman terhadap siklus. */
export function epicDescendantIds(tasks: Task[], epicId: string): Set<string> {
  const children = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.type !== 'epic' || !t.epicId) continue;
    children.set(t.epicId, [...(children.get(t.epicId) ?? []), t.id]);
  }
  const out = new Set<string>();
  const stack = [epicId];
  while (stack.length) {
    const id = stack.pop()!;
    for (const child of children.get(id) ?? []) {
      if (out.has(child) || child === epicId) continue;
      out.add(child);
      stack.push(child);
    }
  }
  return out;
}

/** Rantai epic dari akar sampai epic ini (inklusif). */
export function epicChain(tasks: Task[], epicId: string): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const chain: Task[] = [];
  const seen = new Set<string>();
  let cur = byId.get(epicId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift(cur);
    cur = cur.epicId ? byId.get(cur.epicId) : undefined;
  }
  return chain;
}

/** Jalur bacaan epic, mis. "Platform / Pembayaran / QRIS". */
export function epicPathOf(tasks: Task[], epicId: string): string {
  return epicChain(tasks, epicId).map((t) => t.title).join(' / ');
}

/** Opsi epic untuk proyek, terurut pohon dan berindentasi sesuai kedalaman. */
export function epicOptions(tasks: Task[], projectId: string): EpicOption[] {
  const epics = tasks.filter((t) => t.projectId === projectId && t.type === 'epic');
  const ids = new Set(epics.map((t) => t.id));
  const children = new Map<string, Task[]>();
  const roots: Task[] = [];
  for (const e of epics) {
    const parent = e.epicId && ids.has(e.epicId) && e.epicId !== e.id ? e.epicId : '';
    if (parent) children.set(parent, [...(children.get(parent) ?? []), e]);
    else roots.push(e);
  }
  const byTitle = (a: Task, b: Task) => a.title.localeCompare(b.title, 'id');
  const sortRec = (list: Task[]) => list.sort(byTitle);
  sortRec(roots);
  children.forEach(sortRec);

  const out: EpicOption[] = [];
  const visited = new Set<string>();
  const walk = (e: Task, depth: number) => {
    if (visited.has(e.id)) return;
    visited.add(e.id);
    const label = `${'\u00A0\u00A0'.repeat(depth)}${depth ? '↳ ' : ''}${e.title}`;
    out.push({ task: e, depth, label, path: epicPathOf(tasks, e.id) });
    for (const child of children.get(e.id) ?? []) walk(child, depth + 1);
  };
  roots.forEach((e) => walk(e, 0));
  // Epic dengan induk yang tidak valid/siklus tetap ditampilkan sebagai akar.
  sortRec(epics.filter((e) => !visited.has(e.id)));
  for (const e of epics) if (!visited.has(e.id)) walk(e, 0);
  return out;
}

/** Opsi epic induk untuk sebuah tugas: bukan dirinya dan bukan turunannya. */
export function epicParentOptions(tasks: Task[], projectId: string, taskId?: string): EpicOption[] {
  if (!taskId) return epicOptions(tasks, projectId);
  const banned = new Set<string>([taskId, ...epicDescendantIds(tasks, taskId)]);
  return epicOptions(tasks, projectId).filter((o) => !banned.has(o.task.id));
}
