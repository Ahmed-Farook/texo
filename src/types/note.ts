export interface Note {
  id: string;
  title: string;
  content: string; // HTML string stored by TipTap
  plainTextPreview: string; // snippet for list preview
  drawingStrokes?: string; // JSON string of DrawingStroke[] for seamless in-note stylus annotations
  folderId: string;
  isChecklist?: boolean; // persistent flag indicating this note is a checklist
  isDraft?: boolean; // unsaved new note/checklist discarded if navigated away without edits
  previousContentBackup?: string; // safety snapshot of rich content if accidentally overwritten
  isPinned: boolean;
  isTrash?: boolean;
  deletedAt?: number; // timestamp when moved to Recently Deleted for 7-day auto-purge
  isLocked?: boolean; // whether this note is password protected
  passwordHash?: string; // only in notes locked before v0.4.5; they're encrypted when next opened (see lockedNote.ts)
  passwordHint?: string; // optional hint for the password
  isPurged?: boolean; // sync-only: tombstone for a permanently deleted note (never shown in the UI)
  createdAt: number;
  updatedAt: number;
}

export interface Folder {
  id: string;
  name: string;
  icon?: string;
  isSystem?: boolean;
}

export type ViewMode = 'list' | 'gallery';

export type FilterFolderId = string; // folder ID or special like 'all' | 'trash' | 'pinned'

