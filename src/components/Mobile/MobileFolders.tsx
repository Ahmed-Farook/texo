import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Folder, FolderPlus, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import { useCloseOnBack } from '../../utils/backButton';
import { triggerHaptic } from '../../utils/haptics';
import type { Folder as FolderType } from '../../types/note';
import { DeleteFolderModal } from '../common/DeleteFolderModal';
import { useAuth } from '../../store/AuthContext';
import { MobilePageHeader, mobileHeaderButtonClass, SearchButton, SectionHeading, SettingsButton } from './MobilePageHeader';
import { cardClass } from './MobileNoteCard';

interface MobileFoldersProps {
  onOpenFolder: (folderId: string) => void;
  onOpenSettings: () => void;
  onOpenSearch: () => void;
  hasUpdate: boolean;
}

const HOLD_MS = 450;
const rowClass =
  'w-full min-h-[56px] pl-4 flex items-center gap-3 text-[15px] font-semibold text-left text-kyoto-ink dark:text-kyoto-inkDark';
const tileClass = 'w-full h-[138px] p-4 rounded-[24px] text-left';

const NameForm: React.FC<{
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}> = ({ initial, submitLabel, onSubmit, onCancel }) => {
  const [name, setName] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        triggerHaptic();
        onSubmit(name.trim());
      }}
      className={`${cardClass} ${rowClass} col-span-2 pr-1`}
    >
      <Folder size={22} fill="currentColor" className="shrink-0 text-apple-yellow dark:text-[#A8CEF0]" />
      <input
        type="text"
        autoFocus
        aria-label="Folder name"
        placeholder="Folder name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="flex-1 min-w-0 h-11 text-base font-normal bg-transparent placeholder-kyoto-muted dark:placeholder-kyoto-mutedDark"
      />
      <button
        type="submit"
        disabled={!name.trim()}
        aria-label={submitLabel}
        className="w-11 h-11 flex items-center justify-center text-emerald-700 dark:text-emerald-400 disabled:opacity-30"
      >
        <Check size={20} strokeWidth={2.5} />
      </button>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel"
        className="w-11 h-11 flex items-center justify-center text-[#5A6E82] dark:text-[#8AA0B4]"
      >
        <X size={20} />
      </button>
    </form>
  );
};

export const MobileFolders: React.FC<MobileFoldersProps> = ({ onOpenFolder, onOpenSettings, onOpenSearch, hasUpdate }) => {
  const { user, syncStatus } = useAuth();
  const { notes, folders, createFolder, renameFolder, deleteFolder, deleteFolders } = useNotes();
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [actionFolder, setActionFolder] = useState<FolderType | null>(null);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<{ ids: string[]; name?: string } | null>(null);

  const customFolders = folders.filter(
    (f) => f?.name?.trim() && f.id !== 'default' && f.id !== 'checklists' && f.id !== 'trash'
  );
  const trashCount = notes.filter((n) => n.isTrash).length;
  const countIn = (id: string) => notes.filter((n) => !n.isTrash && n.folderId === id).length;

  const stopSelecting = () => {
    setIsSelecting(false);
    setSelectedIds([]);
  };

  // Back closes what's open here first
  useCloseOnBack(Boolean(deleting || actionFolder || isSelecting || isAdding || editingId), () => {
    if (deleting) setDeleting(null);
    else if (actionFolder) setActionFolder(null);
    else if (isSelecting) stopSelecting();
    else {
      setIsAdding(false);
      setEditingId(null);
    }
  });

  // Holding a folder opens the same options as its ••• button
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStartRef = useRef({ x: 0, y: 0 });
  const wasHeldRef = useRef(false);
  const cancelHold = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
  };
  useEffect(() => cancelHold, []);
  const startHold = (folder: FolderType, e: React.PointerEvent) => {
    cancelHold();
    wasHeldRef.current = false;
    if (isSelecting) return;
    holdStartRef.current = { x: e.clientX, y: e.clientY };
    holdTimerRef.current = setTimeout(() => {
      wasHeldRef.current = true;
      triggerHaptic();
      setActionFolder(folder);
    }, HOLD_MS);
  };

  // The finger that opened the sheet is still down: ignore the tap it makes when lifted
  const [isSheetReady, setIsSheetReady] = useState(false);
  useEffect(() => {
    setIsSheetReady(false);
    if (!actionFolder) return;
    const timer = setTimeout(() => setIsSheetReady(true), 350);
    return () => clearTimeout(timer);
  }, [actionFolder]);

  const allSelected = customFolders.length > 0 && selectedIds.length === customFolders.length;

  return (
    <section className="w-full h-full flex flex-col bg-kyoto-page dark:bg-kyoto-pageDark select-none relative">
      {isSelecting && (
        <div className="min-h-[60px] px-1.5 pt-1 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => setSelectedIds(allSelected ? [] : customFolders.map((f) => f.id))}
            className={mobileHeaderButtonClass}
          >
            {allSelected ? 'Clear' : 'All'}
          </button>
          <h1 className="text-base font-semibold text-kyoto-ink dark:text-kyoto-inkDark">{selectedIds.length} selected</h1>
          <button type="button" onClick={stopSelecting} className={mobileHeaderButtonClass}>
            Done
          </button>
        </div>
      )}

      <div className={`flex-1 min-h-0 overflow-y-auto no-scrollbar px-4 pt-3 space-y-[22px] ${isSelecting ? 'pb-6' : 'pb-28'}`}>
        {!isSelecting && (
          <MobilePageHeader
            title="Folders"
            subtitle={customFolders.length === 0 ? 'None yet' : `${customFolders.length} ${customFolders.length === 1 ? 'folder' : 'folders'}`}
          >
            <SearchButton onClick={onOpenSearch} />
            <SettingsButton onClick={onOpenSettings} hasUpdate={hasUpdate} hasSyncProblem={Boolean(user) && syncStatus === 'error'} />
          </MobilePageHeader>
        )}

        <div className="space-y-2.5">
          {!isSelecting && customFolders.length > 1 && (
            <SectionHeading
              action={{
                label: 'Select',
                onClick: () => {
                  setIsAdding(false);
                  setEditingId(null);
                  setIsSelecting(true);
                },
              }}
            >
              Your folders
            </SectionHeading>
          )}
          <div className="grid grid-cols-2 gap-2.5">
          {customFolders.map((f, i) => {
            if (editingId === f.id) {
              return (
                <NameForm
                  key={f.id}
                  initial={f.name}
                  submitLabel="Save folder name"
                  onSubmit={(name) => {
                    renameFolder(f.id, name);
                    setEditingId(null);
                  }}
                  onCancel={() => setEditingId(null)}
                />
              );
            }
            const isChecked = selectedIds.includes(f.id);
            const isLifted = i === 0 && !isSelecting;
            return (
              <div key={f.id} className="relative min-w-0">
                <button
                  type="button"
                  role={isSelecting ? 'checkbox' : undefined}
                  aria-checked={isSelecting ? isChecked : undefined}
                  aria-label={`${f.name}, ${countIn(f.id)} ${countIn(f.id) === 1 ? 'note' : 'notes'}`}
                  onPointerDown={(e) => startHold(f, e)}
                  onPointerMove={(e) => {
                    if (Math.hypot(e.clientX - holdStartRef.current.x, e.clientY - holdStartRef.current.y) > 10) cancelHold();
                  }}
                  onPointerUp={cancelHold}
                  onPointerCancel={cancelHold}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (wasHeldRef.current) {
                      wasHeldRef.current = false;
                      return;
                    }
                    triggerHaptic();
                    if (isSelecting) {
                      setSelectedIds((prev) => (isChecked ? prev.filter((id) => id !== f.id) : [...prev, f.id]));
                    } else {
                      onOpenFolder(f.id);
                    }
                  }}
                  className={`${tileClass} flex flex-col active:opacity-80 [-webkit-touch-callout:none] ${
                    isLifted
                      ? 'bg-kyoto-lift dark:bg-kyoto-liftDark text-white'
                      : 'bg-kyoto-card dark:bg-kyoto-cardDark text-kyoto-ink dark:text-kyoto-inkDark'
                  }`}
                >
                  {isSelecting ? (
                    <span
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        isChecked
                          ? 'bg-apple-yellow border-apple-yellow dark:bg-[#A8CEF0] dark:border-[#A8CEF0] text-white dark:text-kyoto-pageDark'
                          : 'border-[#B5A98F] dark:border-[#4B6075]'
                      }`}
                    >
                      {isChecked && <Check size={13} strokeWidth={3} />}
                    </span>
                  ) : (
                    <Folder size={26} fill="currentColor" className={`shrink-0 ${isLifted ? '' : 'text-apple-yellow dark:text-[#A8CEF0]'}`} />
                  )}
                  <span className="mt-auto text-[27px] leading-8 font-light">{countIn(f.id)}</span>
                  <span className="w-full truncate text-sm leading-[19px] font-semibold">{f.name}</span>
                </button>
                {!isSelecting && (
                  <button
                    type="button"
                    aria-label={`Options for ${f.name}`}
                    onClick={() => {
                      triggerHaptic();
                      setActionFolder(f);
                    }}
                    className={`absolute top-1.5 right-1.5 w-11 h-11 rounded-full flex items-center justify-center active:opacity-60 ${
                      isLifted ? 'text-[#C3D2DF]' : 'text-kyoto-muted dark:text-kyoto-mutedDark'
                    }`}
                  >
                    <MoreHorizontal size={19} />
                  </button>
                )}
              </div>
            );
          })}
          {!isSelecting &&
            (isAdding ? (
              <NameForm
                initial=""
                submitLabel="Create folder"
                onSubmit={(name) => {
                  createFolder(name);
                  setIsAdding(false);
                }}
                onCancel={() => setIsAdding(false)}
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setEditingId(null);
                  setIsAdding(true);
                }}
                className={`${tileClass} flex flex-col items-center justify-center gap-2 text-sm font-semibold border-[1.5px] border-dashed border-[#A89A82] dark:border-[#4B6075] text-kyoto-ink dark:text-kyoto-inkDark active:opacity-70`}
              >
                <FolderPlus size={22} strokeWidth={1.8} />
                New folder
              </button>
            ))}
          </div>
        </div>

        {!isSelecting && (
          <div className={cardClass}>
            <button type="button" onClick={() => { triggerHaptic(); onOpenFolder('trash'); }} className={`${rowClass} pr-3.5`}>
              <Trash2 size={20} strokeWidth={1.8} className="shrink-0" />
              <span className="flex-1">Recently Deleted</span>
              <span className="text-[13px] font-normal text-kyoto-muted dark:text-kyoto-mutedDark">{trashCount}</span>
              <ChevronRight size={18} className="text-kyoto-muted dark:text-kyoto-mutedDark" />
            </button>
          </div>
        )}
      </div>

      {isSelecting && (
        <div className="px-4 pt-2 pb-4 shrink-0">
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => {
              triggerHaptic();
              setDeleting({ ids: selectedIds });
            }}
            className="w-full h-[52px] rounded-full flex items-center justify-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400 bg-kyoto-card dark:bg-kyoto-cardDark disabled:opacity-40"
          >
            <Trash2 size={16} />
            Delete {selectedIds.length === 1 ? 'folder' : 'folders'}
          </button>
        </div>
      )}

      {actionFolder && (
        <div className="fixed inset-0 z-[120] flex items-end bg-black/50 animate-in fade-in duration-150">
          <div className="absolute inset-0" onClick={() => isSheetReady && setActionFolder(null)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Options for ${actionFolder.name}`}
            className={`relative w-full rounded-t-3xl bg-kyoto-page dark:bg-kyoto-pageDark p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3 ${
              isSheetReady ? '' : 'pointer-events-none'
            }`}
          >
            <p className="px-1 text-base font-semibold truncate text-[#1C2B36] dark:text-[#E8EEF3]">{actionFolder.name}</p>
            <div className={`${cardClass} divide-y divide-kyoto-line dark:divide-kyoto-lineDark`}>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setIsAdding(false);
                  setEditingId(actionFolder.id);
                  setActionFolder(null);
                }}
                className={`${rowClass} pr-3.5`}
              >
                <Pencil size={18} className="text-[#395060] dark:text-[#7EAAD0]" />
                Rename
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic();
                  setDeleting({ ids: [actionFolder.id], name: actionFolder.name });
                  setActionFolder(null);
                }}
                className={`${rowClass} pr-3.5 !text-red-700 dark:!text-red-400`}
              >
                <Trash2 size={18} />
                Delete
              </button>
            </div>
            <button
              type="button"
              onClick={() => setActionFolder(null)}
              className="w-full h-12 rounded-full bg-kyoto-card dark:bg-kyoto-cardDark text-[15px] font-semibold text-kyoto-ink dark:text-kyoto-inkDark"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <DeleteFolderModal
        isOpen={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          if (deleting.name !== undefined) deleteFolder(deleting.ids[0]);
          else {
            deleteFolders(deleting.ids);
            stopSelecting();
          }
          setDeleting(null);
        }}
        folderName={deleting?.name}
        folderCount={deleting?.ids.length ?? 1}
      />
    </section>
  );
};
