import { boardToPng, isWhiteboardNote, parseBoard } from './whiteboard';
import JSZip from 'jszip';
import { generateNotePdfBlob } from './notePdf';
export { generateNotePdfBlob } from './notePdf';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Note } from '../types/note';
import { askSaveOrShare } from '../components/common/SaveOrShareSheet';
import { formatEditorDate } from './dateUtils';
import { escapeHtml } from './cleanHtml';
import { isSafeLink } from './links';
import { htmlToMarkdown, isAddressText } from './noteMarkdown';

/**
 * Converts TipTap HTML into clean plain text while preserving all line breaks,
 * paragraphs, headings, lists, task checklists, quotes, and code blocks.
 */
export function htmlToPlainText(html: string): string {
  if (!html) return '';
  // DOMParser never runs scripts or event handlers found in the note
  const container = new DOMParser().parseFromString(html, 'text/html').body;

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'br') return '\n';
    if (tag === 'hr') return '\n---\n';
    if (el.getAttribute('data-type') === 'math-block') return `$$${el.getAttribute('data-latex') || ''}$$\n`;

    let inner = '';
    el.childNodes.forEach((child) => {
      inner += walk(child);
    });

    if (tag === 'li') {
      const isTask =
        el.getAttribute('data-type') === 'taskItem' ||
        Boolean(el.querySelector(':scope > label > input[type="checkbox"]'));
      const cleanInner = inner.trim().replace(/\n+/g, '\n  ');
      if (isTask) {
        const checkbox = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
        const checked = el.getAttribute('data-checked') === 'true' || Boolean(checkbox?.checked);
        return `${checked ? '[x]' : '[ ]'} ${cleanInner.trim()}\n`;
      }
      const parentTag = el.parentElement?.tagName.toLowerCase();
      if (parentTag === 'ol' && el.parentElement) {
        const index = Array.from(el.parentElement.children).indexOf(el) + (Number(el.parentElement.getAttribute('start')) || 1);
        return `${index}. ${cleanInner.trim()}\n`;
      }
      return `• ${cleanInner.trim()}\n`;
    }

    if (tag === 'td' || tag === 'th') return `${inner.trim().replace(/\s*\n\s*/g, ' ')}\t`;
    if (tag === 'tr') return `${inner.replace(/\t$/, '')}\n`;
    if (tag === 'table') return `${inner}\n`;

    if (tag === 'ul' || tag === 'ol') {
      return `${inner.replace(/\n+$/, '')}\n\n`;
    }

    if (tag === 'blockquote') {
      const lines = inner.replace(/\n+$/, '').split('\n');
      return lines.map((line) => `> ${line}`).join('\n') + '\n\n';
    }

    if (tag === 'pre') {
      return `\`\`\`\n${inner.replace(/\n+$/, '')}\n\`\`\`\n\n`;
    }

    if (tag === 'a') {
      const href = el.getAttribute('href');
      return isSafeLink(href) && !isAddressText(inner, href) ? `${inner} (${href})` : inner;
    }

    if (
      tag === 'h1' ||
      tag === 'h2' ||
      tag === 'h3' ||
      tag === 'h4' ||
      tag === 'p' ||
      tag === 'div'
    ) {
      const clean = inner.replace(/\n+$/, '');
      if (!clean) return '\n';
      return `${clean}\n`;
    }

    return inner;
  };

  let output = '';
  container.childNodes.forEach((child) => {
    output += walk(child);
  });

  return output.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Formats a note into string content and file extension based on chosen text/markup format.
 */
export function formatNoteForExport(
  note: Note,
  formatType: 'markdown' | 'txt' | 'html',
  name = sanitizeFilename(note.title)
): { content: string; ext: string; mimeType: string; pictures: Map<string, Blob> } {
  const pictures = new Map<string, Blob>();
  if (formatType === 'txt') {
    return { content: htmlToPlainText(note.content), ext: 'txt', mimeType: 'text/plain;charset=utf-8', pictures };
  }
  if (formatType === 'markdown') {
    // Pictures go next to the note as files: most apps don't show ones written into the Markdown itself
    const base = name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'picture';
    const content = htmlToMarkdown(note.content, (src) => {
      const picture = dataUrlToBlob(src);
      if (!picture) return src;
      const ext = picture.type.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      const path = `attachments/${base}-${pictures.size + 1}.${ext}`;
      pictures.set(path, picture);
      return path;
    });
    return { content, ext: 'md', mimeType: 'text/markdown;charset=utf-8', pictures };
  }
  const doc = new DOMParser().parseFromString(note.content, 'text/html');
  // The editor keeps a drawn formula as code, which other apps would show as text
  doc.querySelectorAll('[data-type="math-block"]').forEach((el) => (el.textContent = `$$${el.getAttribute('data-latex') || ''}$$`));
  return {
    content: `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(note.title || 'Untitled')}</title></head><body>${doc.body.innerHTML}</body></html>`,
    ext: 'html',
    mimeType: 'text/html;charset=utf-8',
    pictures,
  };
}

function dataUrlToBlob(src: string): Blob | null {
  const match = src.match(/^data:(image\/[\w.+-]+);base64,(.*)$/s);
  if (!match) return null;
  try {
    return new Blob([Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0))], { type: match[1] });
  } catch (_) {
    return null;
  }
}

/**
 * Sanitizes a filename so it is safe on macOS, Windows, and Android.
 */
export function sanitizeFilename(name: string): string {
  return (
    (name || 'Untitled')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'Untitled'
  );
}

/** A path not used before, ignoring case like macOS and Windows do. Adds it to `used`. */
export function uniqueName(path: string, ext: string, used: Set<string>): string {
  let name = `${path}.${ext}`;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${path} (${i}).${ext}`;
  used.add(name.toLowerCase());
  return name;
}

/**
 * Triggers browser download of a Blob as an <a> download fallback.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });

/**
 * Universal export delivery handler supporting:
 * 1. Capacitor Native Android & iOS (saves to device cache and summons native Share / Save sheet)
 * 2. Mobile web browsers (uses Web Share API if supported)
 * 3. Desktop / Web browser standard download
 *
 * False if the user closed the share sheet. Throws if the file couldn't be made.
 */
type FileSaver = { save(file: { name: string; mimeType: string }): Promise<{ saved: boolean }> };

export async function saveOrShareBlob(blob: Blob, filename: string): Promise<boolean> {
  // 1. Capacitor Native App on Android or iOS
  if (Capacitor.isNativePlatform()) {
    // In parts, so a big file doesn't have to fit in memory as text. Whole groups of 3 bytes join up as base64.
    const PART = 3 * 1024 * 1024;
    const file = { path: filename, directory: Directory.Cache };
    for (let start = 0; start === 0 || start < blob.size; start += PART) {
      const data = await blobToBase64(blob.slice(start, start + PART));
      if (start === 0) await Filesystem.writeFile({ ...file, data });
      else await Filesystem.appendFile({ ...file, data });
    }
    const saver: FileSaver | undefined = (window as any).Capacitor?.Plugins?.FileSaver;
    if (saver) {
      const choice = await askSaveOrShare(filename);
      if (choice === 'save') return (await saver.save({ name: filename, mimeType: blob.type.split(';')[0] || 'application/octet-stream' })).saved;
      if (!choice) {
        await Filesystem.deleteFile(file).catch(() => {}); // It holds the notes unencrypted
        return false;
      }
    }
    const { uri } = await Filesystem.getUri(file);
    try {
      await Share.share({ title: filename, url: uri, dialogTitle: `Export ${filename}` });
      return true;
    } catch (err) {
      if (/cancel/i.test((err as Error)?.message || '')) return false;
      throw err;
    }
  }

  // 2. Mobile Web Browsers (Safari / Chrome Mobile) with Web Share API
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, {
        type: blob.type || 'application/octet-stream',
      });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return true;
      }
    } catch (shareErr) {
      if ((shareErr as any)?.name === 'AbortError') {
        return false; // User intentionally dismissed the share sheet
      }
    }
  }

  // 3. Desktop / standard web fallback
  downloadBlob(blob, filename);
  return true;
}

/**
 * Exports a single note directly (including PDF with drawings) to download or native Share sheet.
 */
export async function exportSingleNote(
  note: Note,
  formatType: 'markdown' | 'txt' | 'html' | 'pdf'
): Promise<void> {
  const safeBase = sanitizeFilename(note.title || 'Untitled');
  if (isWhiteboardNote(note)) {
    await saveOrShareBlob(await boardToPng(note), `${safeBase}.png`);
    return;
  }
  if (formatType === 'pdf') {
    const pdfBlob = await generateNotePdfBlob(note);
    await saveOrShareBlob(pdfBlob, `${safeBase}.pdf`);
    return;
  }

  const { content, ext, mimeType, pictures } = formatNoteForExport(note, formatType, safeBase);
  if (pictures.size > 0) {
    const zip = new JSZip();
    zip.file(`${safeBase}.${ext}`, content);
    pictures.forEach((picture, path) => zip.file(path, picture));
    await saveOrShareBlob(await zip.generateAsync({ type: 'blob' }), `${safeBase}.zip`);
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  await saveOrShareBlob(blob, `${safeBase}.${ext}`);
}

/**
 * Bundles multiple selected notes into a single downloadable .zip archive.
 */
export async function exportNotesAsZip(
  notesToExport: Note[],
  formatType: 'markdown' | 'txt' | 'html' | 'pdf' = 'txt'
): Promise<void> {
  if (notesToExport.length === 0) return;

  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const note of notesToExport) {
    const baseName = sanitizeFilename(note.title || 'Untitled');
    const count = usedNames.get(baseName.toLowerCase()) || 0;
    usedNames.set(baseName.toLowerCase(), count + 1);

    if (isWhiteboardNote(note)) {
      if (parseBoard(note.drawingStrokes).elements.length === 0) continue;
      zip.file(count === 0 ? `${baseName}.png` : `${baseName} (${count + 1}).png`, await boardToPng(note));
    } else if (formatType === 'pdf') {
      const pdfBlob = await generateNotePdfBlob(note);
      const uniqueName = count === 0 ? `${baseName}.pdf` : `${baseName} (${count + 1}).pdf`;
      zip.file(uniqueName, pdfBlob);
    } else {
      const name = count === 0 ? baseName : `${baseName} (${count + 1})`;
      const { content, ext, pictures } = formatNoteForExport(note, formatType, name);
      zip.file(`${name}.${ext}`, content);
      pictures.forEach((picture, path) => zip.file(path, picture));
    }
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const dateStr = new Date().toISOString().slice(0, 10);
  await saveOrShareBlob(zipBlob, `texo-notes-${dateStr}.zip`);
}
