import type { Note } from '../types/note';
import { base64ToBytes, bytesToBase64, derivePasswordKey, PASSWORD_ROUNDS } from './crypto';
import { isChecklistNote } from './storage';
import { isWhiteboardNote } from './whiteboard';

/**
 * A locked note is encrypted with a key made from its own password, on this device and in the cloud
 * (there on top of the account's encryption). Without the password nobody can open it, texō included.
 *
 * The encrypted text sits where a drawing would be. Versions of texō that don't know locked notes keep
 * a drawing they can't read, so they can move, pin or sync the note without destroying it.
 * The title, the hint and the kind of note stay readable, for the list.
 */
const PREFIX = '{"type":"texo-locked"';

export type NoteKind = 'note' | 'checklist' | 'whiteboard';

/** What the password protects */
export type PlainNote = Pick<Note, 'content' | 'plainTextPreview' | 'drawingStrokes' | 'isChecklist' | 'previousContentBackup'>;

export interface NoteLock {
  key: CryptoKey;
  salt: string;
  rounds: number;
}

interface SealedText extends Pick<NoteLock, 'salt' | 'rounds'> {
  kind: NoteKind;
  iv: string;
  data: string;
}

export const isSealedNote = (note?: Pick<Note, 'drawingStrokes'> | null): boolean =>
  Boolean(note?.drawingStrokes?.startsWith(PREFIX));

function readSealed(note: Pick<Note, 'drawingStrokes'>): SealedText | null {
  if (!isSealedNote(note)) return null;
  try {
    return JSON.parse(note.drawingStrokes!);
  } catch (_) {
    return null;
  }
}

/** Which section a note belongs in, also while it's locked. */
export function noteKind(note: Note): NoteKind {
  if (isSealedNote(note)) return (note.drawingStrokes!.match(/^.{1,60}?"kind":"(checklist|whiteboard)"/)?.[1] as NoteKind) ?? 'note';
  return isWhiteboardNote(note) ? 'whiteboard' : isChecklistNote(note) ? 'checklist' : 'note';
}

export async function createNoteLock(password: string): Promise<NoteLock> {
  const salt = bytesToBase64(window.crypto.getRandomValues(new Uint8Array(16)));
  return { key: await derivePasswordKey(password, salt, PASSWORD_ROUNDS), salt, rounds: PASSWORD_ROUNDS };
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The fields to store for a locked note. Nothing in them reveals the text. */
export async function sealNote(title: string, plain: PlainNote, lock: NoteLock): Promise<Partial<Note>> {
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const text = JSON.stringify({
    content: plain.content,
    plainTextPreview: plain.plainTextPreview,
    drawingStrokes: plain.drawingStrokes,
    isChecklist: plain.isChecklist,
    previousContentBackup: plain.previousContentBackup,
  });
  const data = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, lock.key, new TextEncoder().encode(text));
  const kind = noteKind({ ...plain, title, folderId: plain.isChecklist ? 'checklists' : 'default' } as Note);
  const sealed = {
    type: 'texo-locked',
    v: 1,
    kind,
    salt: lock.salt,
    rounds: lock.rounds,
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(data)),
  };
  return {
    // Older versions show this in place of the note
    content: `<h1>${escapeHtml(title)}</h1><p>This note is locked. Update texō on this device to open it.</p>`,
    plainTextPreview: '',
    drawingStrokes: JSON.stringify(sealed),
    isChecklist: false,
    previousContentBackup: undefined,
    passwordHash: undefined,
    isLocked: true,
  };
}

/** Null if the key isn't the one the note was locked with. */
export async function openSealedNote(note: Pick<Note, 'drawingStrokes'>, key: CryptoKey): Promise<PlainNote | null> {
  const sealed = readSealed(note);
  if (!sealed) return null;
  try {
    const text = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(sealed.iv) as BufferSource },
      key,
      base64ToBytes(sealed.data) as BufferSource
    );
    const plain = JSON.parse(new TextDecoder().decode(text));
    return {
      content: plain.content || '',
      plainTextPreview: plain.plainTextPreview || '',
      drawingStrokes: plain.drawingStrokes,
      isChecklist: plain.isChecklist,
      previousContentBackup: plain.previousContentBackup,
    };
  } catch (_) {
    return null;
  }
}

/** The lock of a sealed note, for a key that was kept on this device. */
export function lockWithKey(note: Pick<Note, 'drawingStrokes'>, key: CryptoKey): NoteLock | null {
  const sealed = readSealed(note);
  return sealed && { key, salt: sealed.salt, rounds: sealed.rounds };
}

export async function openWithPassword(note: Note, password: string): Promise<{ plain: PlainNote; lock: NoteLock } | null> {
  const sealed = readSealed(note);
  if (!sealed) return null;
  const key = await derivePasswordKey(password, sealed.salt, sealed.rounds);
  const plain = await openSealedNote(note, key);
  return plain && { plain, lock: { key, salt: sealed.salt, rounds: sealed.rounds } };
}
