import { Capacitor } from '@capacitor/core';
import { Note } from '../types/note';
import { isChecklistNote } from './storage';
import { exportKeyToString } from './crypto';
import { parseChecklist, taskNodesWithIds, stampTaskIds, newTaskId } from './checklistHtml';
import { serverNow } from './clock';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../lib/supabase';

export type WidgetBgPreset =
  | 'auto'
  | 'paper'
  | 'slate'
  | 'white'
  | 'black'
  | 'ocean'
  | 'sand'
  | 'forest'
  | 'plum';

export type WidgetTextMode = 'auto' | 'light' | 'dark';

export type WidgetIconStyle = 'white' | 'classic';

export interface WidgetAppearanceConfig {
  preset: WidgetBgPreset;
  opacity: number; // 0 to 100
  textMode: WidgetTextMode;
  showBorder: boolean;
  /** Look of the 1x1 home-screen icon widget */
  iconStyle: WidgetIconStyle;
}

export const DEFAULT_WIDGET_APPEARANCE: WidgetAppearanceConfig = {
  preset: 'auto',
  opacity: 100,
  textMode: 'auto',
  showBorder: true,
  iconStyle: 'white',
};

const WIDGET_APPEARANCE_STORAGE_KEY = 'texo_widget_appearance_v1';

export const WIDGET_BG_PRESETS: {
  id: WidgetBgPreset;
  label: string;
  swatch: string;
  border: string;
  isLightSurface: boolean;
}[] = [
  { id: 'auto', label: 'Match App', swatch: '#FAF6EF', border: '#DFD3C0', isLightSurface: true },
  { id: 'paper', label: 'Paper', swatch: '#FAF6EF', border: '#DFD3C0', isLightSurface: true },
  { id: 'slate', label: 'Dark Slate', swatch: '#16202A', border: '#223344', isLightSurface: false },
  { id: 'white', label: 'Pure White', swatch: '#FFFFFF', border: '#D1D5DB', isLightSurface: true },
  { id: 'black', label: 'AMOLED', swatch: '#0B0D10', border: '#2E343B', isLightSurface: false },
  { id: 'ocean', label: 'Ocean', swatch: '#142C42', border: '#2C5275', isLightSurface: false },
  { id: 'sand', label: 'Warm Sand', swatch: '#EFE3CE', border: '#D2C0A4', isLightSurface: true },
  { id: 'forest', label: 'Forest', swatch: '#162920', border: '#2A4B3B', isLightSurface: false },
  { id: 'plum', label: 'Plum', swatch: '#261B2E', border: '#473457', isLightSurface: false },
];

export async function getWidgetAppearance(): Promise<WidgetAppearanceConfig> {
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (Capacitor.isNativePlatform() && widgetPlugin?.getWidgetAppearance) {
    try {
      const res = await widgetPlugin.getWidgetAppearance();
      if (res) {
        const cfg: WidgetAppearanceConfig = {
          preset: (res.preset || 'auto') as WidgetBgPreset,
          opacity: typeof res.opacity === 'number' ? Math.max(0, Math.min(100, res.opacity)) : 100,
          textMode: (res.textMode || 'auto') as WidgetTextMode,
          showBorder: typeof res.showBorder === 'boolean' ? res.showBorder : true,
          iconStyle: res.iconStyle === 'classic' ? 'classic' : 'white',
        };
        try {
          localStorage.setItem(WIDGET_APPEARANCE_STORAGE_KEY, JSON.stringify(cfg));
        } catch (_) {}
        return cfg;
      }
    } catch (err) {
      console.warn('Failed reading native widget appearance:', err);
    }
  }
  try {
    const saved = localStorage.getItem(WIDGET_APPEARANCE_STORAGE_KEY);
    if (saved) {
      return { ...DEFAULT_WIDGET_APPEARANCE, ...JSON.parse(saved) };
    }
  } catch (_) {}
  return DEFAULT_WIDGET_APPEARANCE;
}

export async function setWidgetAppearance(config: WidgetAppearanceConfig): Promise<void> {
  try {
    localStorage.setItem(WIDGET_APPEARANCE_STORAGE_KEY, JSON.stringify(config));
  } catch (_) {}

  if (!Capacitor.isNativePlatform()) return;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.setWidgetAppearance) return;

  try {
    await widgetPlugin.setWidgetAppearance({
      preset: config.preset,
      opacity: Math.max(0, Math.min(100, Math.round(config.opacity))),
      textMode: config.textMode,
      showBorder: config.showBorder,
      iconStyle: config.iconStyle,
    });
  } catch (err) {
    console.warn('Failed saving widget appearance:', err);
  }
}

/** Asks the launcher to place the texō icon widget. False when the launcher doesn't support it. */
export async function addIconToHomeScreen(): Promise<boolean> {
  const widgetPlugin = (window as any)?.Capacitor?.Plugins?.NotesWidget;
  if (!Capacitor.isNativePlatform() || !widgetPlugin?.addIconToHomeScreen) return false;
  try {
    const res = await widgetPlugin.addIconToHomeScreen();
    return Boolean(res?.requested);
  } catch (err) {
    console.warn('Failed adding icon to home screen:', err);
    return false;
  }
}

export async function syncCloudCredentialsToAndroidWidget(params: {
  accessToken: string;
  refreshToken: string;
  expiresAt?: number;
  userId: string;
  encryptionKey: CryptoKey | null;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.setCloudConfig) return;

  try {
    const e2eeKey = params.encryptionKey ? await exportKeyToString(params.encryptionKey) : '';
    await widgetPlugin.setCloudConfig({
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: SUPABASE_ANON_KEY,
      accessToken: params.accessToken,
      refreshToken: params.refreshToken,
      expiresAt: params.expiresAt || 0,
      userId: params.userId,
      e2eeKey,
    });
  } catch (err) {
    console.warn('Failed syncing cloud credentials to Android widget:', err);
  }
}

export async function clearCloudCredentialsFromAndroidWidget(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.clearCloudConfig) return;
  try {
    await widgetPlugin.clearCloudConfig();
  } catch (_) {}
}

export async function getRefreshedCloudSessionFromAndroid(): Promise<{
  accessToken: string;
  refreshToken: string;
} | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.getRefreshedCloudSession) return null;
  try {
    const res = await widgetPlugin.getRefreshedCloudSession();
    if (res?.refreshed && res.accessToken && res.refreshToken) {
      return {
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
      };
    }
  } catch (_) {}
  return null;
}

export interface WidgetTodoItem {
  id: string;
  text: string;
  checked: boolean;
}

export const WIDGET_PINNED_NOTE_KEY = 'texo_pinned_widget_note_id';

export function getWidgetPinnedNoteId(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(WIDGET_PINNED_NOTE_KEY);
}

export function setWidgetPinnedNoteId(noteId: string | null): void {
  if (typeof window === 'undefined') return;
  if (noteId) {
    localStorage.setItem(WIDGET_PINNED_NOTE_KEY, noteId);
  } else {
    localStorage.removeItem(WIDGET_PINNED_NOTE_KEY);
  }
}

/**
 * Extracts task list checklist items (with their stable ids) from a Note's HTML content.
 */
export function extractChecklistFromHtml(html: string): WidgetTodoItem[] {
  if (!html) return [];
  if (typeof document !== 'undefined' && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return taskNodesWithIds(doc, 'li[data-type="taskItem"], li:has(input[type="checkbox"])').map(
        ({ id, text, checked }) => ({ id, text, checked })
      );
    } catch (_) {}
  }
  return parseChecklist(html).tasks;
}

/**
 * Updates theme preference in Android SharedPreferences & updates all home screen widgets + status/nav bars.
 */
export async function syncThemeToAndroid(theme: 'light' | 'dark'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.setWidgetTheme) return;
  try {
    await widgetPlugin.setWidgetTheme({ theme });
  } catch (err) {
    console.warn('Failed to sync theme to Android widgets:', err);
  }
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOrCreateTaskList(doc: Document): HTMLElement {
  let list = doc.querySelector('ul[data-type="taskList"]') as HTMLElement | null;
  if (!list) {
    list = doc.createElement('ul');
    list.setAttribute('data-type', 'taskList');
    doc.body.appendChild(list);
  }
  return list;
}

/**
 * Computes checklist summary string ("2/5 completed" or "0 tasks completed").
 */
function computeChecklistPreview(html: string): string {
  const items = extractChecklistFromHtml(html);
  if (items.length === 0) return '0 tasks completed';
  const done = items.filter((i) => i.checked).length;
  return `${done}/${items.length} completed`;
}

/**
 * Finds the task a widget op refers to: by its stable id first, then by TEXT (row index only as a
 * tie-breaker). Never by position alone — positions drift whenever the checklist is edited elsewhere.
 * All task ids are stamped into the document so edits keep them.
 */
function findTaskNode(
  doc: Document,
  itemId: string | undefined,
  itemText: string,
  hintIndex: number | undefined,
  preferChecked?: boolean
): Element | null {
  const infos = taskNodesWithIds(doc);
  stampTaskIds(infos);
  if (itemId) {
    const byId = infos.find((i) => i.id === itemId);
    if (byId) return byId.node;
  }
  const target = (itemText || '').trim();
  if (!target) return null;
  if (typeof hintIndex === 'number' && infos[hintIndex] && infos[hintIndex].text === target) {
    return infos[hintIndex].node;
  }
  const matches = infos.filter((i) => i.text === target);
  if (matches.length === 0) return null;
  if (preferChecked !== undefined) {
    const preferred = matches.find((i) => i.checked === preferChecked);
    if (preferred) return preferred.node;
  }
  return matches[0].node;
}

/**
 * Sets a task's checked state (found by text). Ordering matches ChecklistEditor & Google Tasks:
 * - Checked items move to top of Completed section (first checked item)
 * - Unchecked items move to bottom of Active section (right before first checked item)
 */
export function toggleTaskItemInHtml(
  html: string,
  itemId: string | undefined,
  itemText: string,
  hintIndex: number | undefined,
  checked: boolean
): string {
  if (!html || typeof document === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const target = findTaskNode(doc, itemId, itemText, hintIndex, !checked);
    if (!target) return html;
    if ((target.getAttribute('data-checked') === 'true') === checked) return html; // already applied

    target.setAttribute('data-checked', checked ? 'true' : 'false');
    const cb = target.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    if (cb) {
      cb.checked = checked;
      if (checked) cb.setAttribute('checked', 'checked');
      else cb.removeAttribute('checked');
    }

    const parentList = target.parentElement;
    if (parentList && parentList.getAttribute('data-type') === 'taskList') {
      const otherCompleted = Array.from(
        parentList.querySelectorAll('li[data-type="taskItem"][data-checked="true"]')
      ).find((el) => el !== target);
      if (otherCompleted) parentList.insertBefore(target, otherCompleted);
      else parentList.appendChild(target);
    }
    return doc.body.innerHTML;
  } catch (_) {
    return html;
  }
}

/** Deletes a task (found by text). */
export function deleteTaskItemInHtml(
  html: string,
  itemId: string | undefined,
  itemText: string,
  hintIndex?: number
): string {
  if (!html || typeof document === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const target = findTaskNode(doc, itemId, itemText, hintIndex);
    if (!target) return html;
    target.remove();
    return doc.body.innerHTML;
  } catch (_) {
    return html;
  }
}

/** Replaces a task's text (found by its previous text). */
export function editTaskItemInHtml(
  html: string,
  itemId: string | undefined,
  itemText: string,
  hintIndex: number | undefined,
  newText: string
): string {
  const clean = (newText || '').replace(/[\r\n]+/g, ' ').trim();
  if (!html || !clean || typeof document === 'undefined') return html;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const target = findTaskNode(doc, itemId, itemText, hintIndex);
    if (!target) return html;
    const content = target.querySelector(':scope > div') || target;
    content.innerHTML = `<p>${escapeHtmlText(clean)}</p>`;
    return doc.body.innerHTML;
  } catch (_) {
    return html;
  }
}

/**
 * Inserts a new unchecked taskItem at the top of the checklist.
 */
export function addTaskItemToHtml(html: string, text: string, id: string = newTaskId()): string {
  const cleanText = text.trim();
  if (!cleanText) return html;
  try {
    if (typeof document !== 'undefined') {
      const doc = new DOMParser().parseFromString(html || '<h1>To-Do List</h1><ul data-type="taskList"></ul>', 'text/html');
      const list = getOrCreateTaskList(doc);

      // Remove empty placeholder taskItem if list only had placeholder
      Array.from(list.querySelectorAll('li[data-type="taskItem"]')).forEach((node) => {
        const clone = node.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('input, label').forEach((el) => el.remove());
        if ((clone.textContent || '').trim().length === 0) {
          node.remove();
        }
      });

      stampTaskIds(taskNodesWithIds(doc));
      const li = doc.createElement('li');
      li.setAttribute('data-type', 'taskItem');
      li.setAttribute('data-checked', 'false');
      li.setAttribute('data-id', id);
      li.innerHTML = `<label><input type="checkbox"><span></span></label><div><p>${escapeHtmlText(cleanText)}</p></div>`;

      list.insertBefore(li, list.firstChild);

      return doc.body.innerHTML;
    }
  } catch (_) {}

  const taskHtml = `<li data-type="taskItem" data-checked="false" data-id="${escapeHtmlText(id)}"><label><input type="checkbox"><span></span></label><div><p>${escapeHtmlText(cleanText)}</p></div></li>`;
  if (html && /<ul[^>]*data-type="taskList"[^>]*>/.test(html)) {
    return html.replace(/(<ul[^>]*data-type="taskList"[^>]*>)/, `$1${taskHtml}`);
  }
  return `${html || '<h1>To-Do List</h1>'}<ul data-type="taskList">${taskHtml}</ul>`;
}

export interface PendingWidgetLaunch {
  action: 'open_note' | 'add_checklist_item' | 'new_note';
  noteId?: string;
}

let isConsumingWidgetLaunch = false;

/**
 * Atomically retrieves and clears any pending widget launch intent stored by MainActivity
 * (reliable across both cold starts and warm background resumes).
 */
export async function consumePendingWidgetLaunch(): Promise<PendingWidgetLaunch | null> {
  if (!Capacitor.isNativePlatform() || isConsumingWidgetLaunch) return null;
  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.consumePendingLaunch) return null;

  isConsumingWidgetLaunch = true;
  try {
    const res = await widgetPlugin.consumePendingLaunch();
    if (res && typeof res.action === 'string' && res.action.length > 0) {
      return {
        action: res.action as PendingWidgetLaunch['action'],
        noteId: typeof res.noteId === 'string' && res.noteId.length > 0 ? res.noteId : undefined,
      };
    }
  } catch (err) {
    console.warn('Failed to consume pending widget launch:', err);
  } finally {
    isConsumingWidgetLaunch = false;
  }
  return null;
}

/**
 * Finds the most relevant note for the widget:
 * 1. The note explicitly pinned to the widget by the user.
 * 2. The currently active note if it has checklist items or text.
 * 3. Or a pinned note that contains checklist items.
 * 4. Or the latest updated note with checklist items.
 * 5. Or the latest non-trash note.
 */
export function findBestWidgetNote(notes: Note[], activeNoteId: string | null): Note | null {
  const activeNotes = notes.filter((n) => !n.isTrash && !n.isLocked && !n.isDraft);
  if (activeNotes.length === 0) return null;

  // 1. Explicit user selection for widget
  const pinnedWidgetId = getWidgetPinnedNoteId();
  if (pinnedWidgetId) {
    const chosen = activeNotes.find((n) => n.id === pinnedWidgetId);
    if (chosen) return chosen;
  }

  // 2. Active note if it is a checklist
  if (activeNoteId) {
    const active = activeNotes.find((n) => n.id === activeNoteId);
    if (active && isChecklistNote(active)) {
      return active;
    }
  }

  // 3. Most recently updated checklist
  const checklistFolderNote = activeNotes.find((n) => isChecklistNote(n));
  if (checklistFolderNote) return checklistFolderNote;

  // 4. Active note (fallback)
  if (activeNoteId) {
    const active = activeNotes.find((n) => n.id === activeNoteId);
    if (active) return active;
  }

  // 6. Pinned note or first note
  const pinned = activeNotes.find((n) => n.isPinned);
  if (pinned) return pinned;

  return activeNotes[0] || null;
}

/**
 * Syncs the selected note and its checklist items to the Android home screen widget.
 */
export async function syncNoteToAndroidWidget(notes: Note[], activeNoteId: string | null): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.updateWidgetData) return;

  const targetNote = findBestWidgetNote(notes, activeNoteId);
  if (!targetNote) {
    try {
      await widgetPlugin.updateWidgetData({
        noteId: '',
        title: 'To-Do List',
        items: [],
      });
    } catch (_) {}
    return;
  }

  const items = extractChecklistFromHtml(targetNote.content || '');

  // If note has no checklist items, include first few plain text lines as items
  const widgetItems =
    items.length > 0
      ? items
      : (targetNote.plainTextPreview || '')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 6)
          .map((text, i) => ({ id: `line-${i}`, text, checked: false }));

  try {
    await widgetPlugin.updateWidgetData({
      noteId: targetNote.id,
      title: targetNote.title || 'To-Do List',
      items: widgetItems,
    });
    // Also sync all available checklists for multi-widget note selection
    await syncAllChecklistsToAndroidWidget(notes);
  } catch (err) {
    console.warn('Failed to sync data to Android widget:', err);
  }
}

/**
 * Syncs all available checklists to Android so each home screen widget can choose and display its list.
 */
export async function syncAllChecklistsToAndroidWidget(notes: Note[]): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin?.syncAllChecklists) return;

  const checklistNotes = notes.filter(
    (n) => !n.isTrash && !n.isLocked && !n.isDraft && isChecklistNote(n)
  );

  const payload = checklistNotes.map((note) => ({
    id: note.id,
    title: note.title || 'To-Do List',
    items: extractChecklistFromHtml(note.content || ''),
    folderId: note.folderId || 'checklists',
    isPinned: Boolean(note.isPinned),
    createdAt: note.createdAt || Date.now(),
    updatedAt: note.updatedAt || Date.now(),
  }));

  try {
    await widgetPlugin.syncAllChecklists({ checklists: payload });
  } catch (err) {
    console.warn('Failed to sync all checklists to Android:', err);
  }
}

/**
 * Applies to-do changes made on the Android widget that have NOT already reached the cloud
 * (the widget uploads its own changes in the background and removes them from this queue).
 *
 * Call this only AFTER pulling the latest notes from the cloud, so the ops land on the newest
 * version of each checklist. Tasks are matched by text, never by position alone.
 */
export async function syncPendingWidgetToggles(
  notes: Note[],
  updateNote: (id: string, updates: Partial<Note>) => void
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;

  const win = typeof window !== 'undefined' ? (window as any) : undefined;
  const widgetPlugin = win?.Capacitor?.Plugins?.NotesWidget;
  if (!widgetPlugin) return;

  const modifiedHtmlMap = new Map<string, string>();

  const resolveWorkingContent = (noteId: string): { id: string; content: string } | null => {
    const target =
      notes.find((n) => n.id === noteId) ||
      (noteId ? null : notes.find((n) => isChecklistNote(n)));
    if (!target || target.isTrash) return null;
    return { id: target.id, content: modifiedHtmlMap.get(target.id) ?? target.content ?? '' };
  };

  try {
    if (widgetPlugin.getPendingWidgetOps) {
      const opsRes = await widgetPlugin.getPendingWidgetOps();
      const ops = opsRes?.ops;
      if (Array.isArray(ops) && ops.length > 0) {
        for (const item of ops) {
          const { op, noteId, itemIndex, itemId, itemText, checked, text } = item || {};
          const id = typeof itemId === 'string' && itemId ? itemId : undefined;
          const resolved = resolveWorkingContent(noteId || '');
          if (!resolved) continue;
          const hint = typeof itemIndex === 'number' ? itemIndex : undefined;

          let nextHtml = resolved.content;
          if (op === 'add' && typeof text === 'string' && text.trim()) {
            nextHtml = addTaskItemToHtml(resolved.content, text, id);
          } else if (typeof itemText !== 'string' || !itemText.trim()) {
            // Legacy position-only op from an older widget build: unsafe to replay, skip it
            continue;
          } else if (op === 'toggle') {
            nextHtml = toggleTaskItemInHtml(resolved.content, id, itemText, hint, Boolean(checked));
          } else if (op === 'delete') {
            nextHtml = deleteTaskItemInHtml(resolved.content, id, itemText, hint);
          } else if (op === 'edit' && typeof text === 'string') {
            nextHtml = editTaskItemInHtml(resolved.content, id, itemText, hint, text);
          }
          modifiedHtmlMap.set(resolved.id, nextHtml);
        }
      }
    }

    // Legacy queues from older widget builds: position-only toggles are dropped (unsafe), adds are kept
    if (widgetPlugin.getPendingToggles) {
      await widgetPlugin.getPendingToggles();
    }
    if (widgetPlugin.getPendingAdds) {
      const addsRes = await widgetPlugin.getPendingAdds();
      const adds = addsRes?.adds;
      if (Array.isArray(adds)) {
        for (const a of adds) {
          if (!a?.text || !a.text.trim()) continue;
          const resolved = resolveWorkingContent(a.noteId || '');
          if (!resolved) continue;
          modifiedHtmlMap.set(resolved.id, addTaskItemToHtml(resolved.content, a.text));
        }
      }
    }

    // Apply the net change per note as a fresh edit so it wins over (and uploads to) the cloud copy
    for (const [id, finalHtml] of modifiedHtmlMap.entries()) {
      const original = notes.find((n) => n.id === id);
      if (original && finalHtml !== original.content) {
        updateNote(id, {
          content: finalHtml,
          plainTextPreview: computeChecklistPreview(finalHtml),
          updatedAt: Math.max(serverNow(), (original.updatedAt || 0) + 1),
        });
      }
    }
  } catch (err) {
    console.warn('Failed to apply pending widget actions:', err);
  }
}
