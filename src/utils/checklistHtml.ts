/**
 * Shared checklist HTML model used by the checklist editor, the Android widget bridge and sync.
 *
 * Every task carries a stable id in `data-id`. Tasks saved before ids existed get a DETERMINISTIC id
 * derived from their text (+ occurrence number for duplicates), so every device derives the same id
 * for the same legacy task. The Android widget (WidgetCloudSyncHelper.java) uses the same derivation.
 */

export interface ChecklistTask {
  id: string;
  text: string;
  checked: boolean;
}

export interface ParsedChecklist {
  title: string;
  tasks: ChecklistTask[];
}

/** 32-bit FNV-1a over UTF-16 code units, as 8 hex chars. Must match WidgetTaskOps.fnv1a in Java. */
export function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function deriveTaskId(text: string, occurrence: number): string {
  return `t${fnv1a(text.trim())}${occurrence > 0 ? `-${occurrence}` : ''}`;
}

export function newTaskId(): string {
  return `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeChecklistText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function taskNodeText(node: Element): string {
  const clone = node.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('input, label').forEach((el) => el.remove());
  return (clone.textContent || '').trim();
}

export interface TaskNodeInfo {
  node: Element;
  id: string;
  text: string;
  checked: boolean;
}

/**
 * Returns the non-empty task nodes of a document with their (explicit or derived) ids.
 * Duplicate explicit ids are made unique so every task can be addressed.
 */
export function taskNodesWithIds(doc: Document, selector = 'li[data-type="taskItem"]'): TaskNodeInfo[] {
  const seenText = new Map<string, number>();
  const usedIds = new Set<string>();
  const out: TaskNodeInfo[] = [];
  doc.querySelectorAll(selector).forEach((node) => {
    const text = taskNodeText(node);
    if (!text) return;
    const occurrence = seenText.get(text) ?? 0;
    seenText.set(text, occurrence + 1);
    let id = (node.getAttribute('data-id') || '').trim() || deriveTaskId(text, occurrence);
    if (usedIds.has(id)) id = `${id}~${out.length}`;
    usedIds.add(id);
    const checkbox = node.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    const checked = node.getAttribute('data-checked') === 'true' || Boolean(checkbox?.checked);
    out.push({ node, id, text, checked });
  });
  return out;
}

/** Writes each task's id into `data-id` so it survives text edits. */
export function stampTaskIds(infos: TaskNodeInfo[]): void {
  infos.forEach((i) => i.node.setAttribute('data-id', i.id));
}

export function parseChecklist(html: string, fallbackTitle = 'To-Do List'): ParsedChecklist {
  let title = fallbackTitle || 'To-Do List';
  if (!html) return { title, tasks: [] };

  if (typeof document !== 'undefined' && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const h1 = doc.querySelector('h1');
      if (h1 && h1.textContent?.trim()) title = h1.textContent.trim();
      const tasks = taskNodesWithIds(doc).map(({ id, text, checked }) => ({ id, text, checked }));
      return { title, tasks };
    } catch (_) {}
  }

  // Fallback regex parser (non-DOM environments)
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (titleMatch && titleMatch[1]) title = titleMatch[1].replace(/<[^>]*>/g, '').trim() || title;
  const tasks: ChecklistTask[] = [];
  const seen = new Map<string, number>();
  const re = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    if (!/data-type=["']taskItem["']/.test(attrs)) continue;
    const text = m[2].replace(/<[^>]*>/g, '').trim();
    if (!text) continue;
    const occ = seen.get(text) ?? 0;
    seen.set(text, occ + 1);
    const idMatch = attrs.match(/data-id=["']([^"']+)["']/);
    tasks.push({
      id: idMatch ? idMatch[1] : deriveTaskId(text, occ),
      text,
      checked: /data-checked=["']true["']/.test(attrs),
    });
  }
  return { title, tasks };
}

/** Serializes tasks in the given order (callers keep active tasks before completed ones). */
export function serializeChecklist(title: string, tasks: ChecklistTask[]): string {
  const safeTitle = escapeChecklistText(title.trim() || 'To-Do List');
  const lis = tasks
    .filter((t) => t.text.trim().length > 0)
    .map((t) =>
      t.checked
        ? `<li data-type="taskItem" data-checked="true" data-id="${escapeChecklistText(t.id)}"><label><input type="checkbox" checked="checked"><span></span></label><div><p>${escapeChecklistText(t.text)}</p></div></li>`
        : `<li data-type="taskItem" data-checked="false" data-id="${escapeChecklistText(t.id)}"><label><input type="checkbox"><span></span></label><div><p>${escapeChecklistText(t.text)}</p></div></li>`
    )
    .join('');
  const body =
    lis ||
    '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"><span></span></label><div><p></p></div></li>';
  return `<h1>${safeTitle}</h1><ul data-type="taskList">${body}</ul>`;
}

/**
 * Three-way merge of two edited versions of the same checklist against their common base.
 * Changes from BOTH sides are kept task by task:
 *  - a task added on either side is kept (new tasks on top),
 *  - a task deleted on one side is removed, unless the other side changed it,
 *  - text / checked changes are taken from whichever side made them (the newer side wins a tie).
 */
export function mergeChecklists(
  base: ParsedChecklist,
  local: ParsedChecklist,
  remote: ParsedChecklist,
  remoteIsNewer: boolean
): ParsedChecklist {
  const newer = remoteIsNewer ? remote : local;
  const older = remoteIsNewer ? local : remote;
  const baseMap = new Map(base.tasks.map((t) => [t.id, t]));
  const newerMap = new Map(newer.tasks.map((t) => [t.id, t]));
  const olderMap = new Map(older.tasks.map((t) => [t.id, t]));

  const changed = (t: ChecklistTask | undefined, b: ChecklistTask | undefined) =>
    !!t && !!b && (t.text !== b.text || t.checked !== b.checked);

  const pick = (id: string): ChecklistTask | null => {
    const b = baseMap.get(id);
    const n = newerMap.get(id);
    const o = olderMap.get(id);
    if (!b) return n || o || null; // added on one (or both) sides
    if (!n && !o) return null; // deleted on both
    if (!n) return changed(o, b) ? o! : null; // deleted on newer side
    if (!o) return changed(n, b) ? n : null; // deleted on older side
    return {
      id,
      text: n.text !== b.text ? n.text : o.text,
      checked: n.checked !== b.checked ? n.checked : o.checked,
    };
  };

  // Order: tasks only the older side added go on top, then the newer side's order, then leftovers
  const order: string[] = [];
  const pushId = (id: string) => {
    if (!order.includes(id)) order.push(id);
  };
  older.tasks.filter((t) => !baseMap.has(t.id) && !newerMap.has(t.id)).forEach((t) => pushId(t.id));
  newer.tasks.forEach((t) => pushId(t.id));
  older.tasks.forEach((t) => pushId(t.id));

  const merged = order.map(pick).filter((t): t is ChecklistTask => t !== null);
  const tasks = [...merged.filter((t) => !t.checked), ...merged.filter((t) => t.checked)];

  const title = newer.title !== base.title ? newer.title : older.title;
  return { title, tasks };
}

/** Ticks or unticks one task, in the order the checklist editor keeps: open tasks, then the latest done. */
export function toggleChecklistTask(html: string, taskId: string): { content: string; plainTextPreview: string } | null {
  const { title, tasks } = parseChecklist(html);
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  const others = tasks.filter((t) => t !== task);
  const open = others.filter((t) => !t.checked);
  const done = others.filter((t) => t.checked);
  if (task.checked) open.push({ ...task, checked: false });
  else done.unshift({ ...task, checked: true });
  return {
    content: serializeChecklist(title, [...open, ...done]),
    plainTextPreview: `${done.length}/${tasks.length} completed`,
  };
}
