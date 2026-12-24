import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Folder, FolderPlus, MoreHorizontal, Pencil, Trash2, X } from 'lucide-react';
import { useNotes } from '../../store/NotesContext';
import { triggerHaptic } from '../../utils/haptics';
import type { Folder as FolderType } from '../../types/note';
import { DeleteFolderModal } from '../common/DeleteFolderModal';
import { MobilePageHeader, mobileHeaderButtonClass, SettingsButton } from './MobilePageHeader';

interface MobileFoldersProps {
  onOpenFolder: (folderId: string) => void;
  onOpenSettings: () => void;
  hasUpdate: boolean;
  /** Lets the Android back button close what's open here first. Returns false when nothing was. */
  backRef: React.MutableRefObject<(() => boolean) | null>;
}

const HOLD_MS = 450;
// Same card as Settings. Keep it see-through: with a solid background, Android's WebView (seen on 133)
// draws the scrolling list twice and loses the page title.
const cardClass =
  'rounded-xl overflow-hidden border border-[#DFD3C0] dark:border-[#263747] bg-[#EFE7D8]/60 dark:bg-[#1C2733]/70 divide-y divide-[#DFD3C0]/70 dark:divide-[#263747]';
const rowClass = 'w-full min-h-[52px] pl-3.5 flex items-center gap-3 text-sm text-left text-[#1C2B36] dark:text-[#E8EEF3]';
const iconClass =
  'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[#CDDBE6] dark:bg-[#203448] text-[#213A50] dark:text-[#7EAAD0]';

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
      className={`${rowClass} pr-1`}
    >
      <div className={iconClass}>
        <Folder size={18} fill="currentColor" />
      </div>
      <input
        type="text"
        autoFocus
        aria-label="Folder name"
        placeholder="Folder name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="flex-1 min-w-0 h-10 text-base bg-transparent placeholder-[#5A6E82]/70 dark:placeholder-[#8AA0B4]/60"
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

export const MobileFolders: React.FC<MobileFoldersProps> = ({ onOpenFolder, onOpenSettings, hasUpdate, backRef }) => {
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

  // Re-assigned every render so it always sees what's open now
  backRef.current = () => {
    if (deleting) setDeleting(null);
    else if (actionFolder) setActionFolder(null);
    else if (isSelecting) stopSelecting();
    else if (isAdding || editingId) {
      setIsAdding(false);
      setEditingId(null);
    } else return false;
    return true;
  };
  useEffect(
    () => () => {
      backRef.current = null;
    },
    [backRef]
  );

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
    <section className="w-full h-full flex flex-col bg-[#F6EFE4] dark:bg-[#16202A] select-none relative">
      <MobilePageHeader title={isSelecting ? `${selectedIds.length} selected` : 'Folders'}>
        {isSelecting ? (
          <>
            <button
              type="button"
              onClick={() => setSelectedIds(allSelected ? [] : customFolders.map((f) => f.id))}
              className={mobileHeaderButtonClass}
            >
              {allSelected ? 'Clear' : 'All'}
            </button>
            <button type="button" onClick={stopSelecting} className={mobileHeaderButtonClass}>
              Done
            </button>
          </>
        ) : (
          customFolders.length > 1 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                setIsAdding(false);
                setEditingId(null);
                setIsSelecting(true);
              }}
              className={mobileHeaderButtonClass}
            >
              Select
            </button>
          )
        )}
        {!isSelecting && <SettingsButton onClick={onOpenSettings} hasUpdate={hasUpdate} />}
      </MobilePageHeader>

      <div className="flex-1 overflow-y-auto px-4 pt-1 pb-6 space-y-4">
        <div className={cardClass}>
          {customFolders.map((f) => {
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
            return (
              <div key={f.id} className="flex items-center">
                <button
                  type="button"
                  role={isSelecting ? 'checkbox' : undefined}
                  aria-checked={isSelecting ? isChecked : undefined}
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
                  className={`${rowClass} flex-1 min-w-0 ${isSelecting ? 'pr-3.5' : ''}`}
                >
                  {isSelecting ? (
                    <span
                      className={`w-6 h-6 mx-1 rounded-full border-2 flex items-center justify-center shrink-0 ${
                        isChecked
                          ? 'bg-apple-yellow border-apple-yellow dark:bg-[#345A7D] dark:border-[#7EAAD0] text-white'
                          : 'border-[#B5A98F] dark:border-[#4B6075]'
                      }`}
                    >
                      {isChecked && <Check size={13} strokeWidth={3} />}
                    </span>
                  ) : (
                    <span className={iconClass}>
                      <Folder size={18} fill="currentColor" />
                    </span>
                  )}
                  <span className="flex-1 truncate font-medium">{f.name}</span>
                  <span className="text-sm text-[#5A6E82] dark:text-[#8AA0B4]">{countIn(f.id)}</span>
                </button>
                {!isSelecting && (
                  <button
                    type="button"
                    aria-label={`Options for ${f.name}`}
                    onClick={() => {
                      triggerHaptic();
                      setActionFolder(f);
                    }}
                    className="w-12 h-[52px] flex items-center justify-center text-[#5A6E82] dark:text-[#8AA0B4] shrink-0"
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
                className={`${rowClass} pr-3.5 font-semibold !text-[#213A50] dark:!text-[#7EAAD0]`}
              >
                <span className={iconClass}>
                  <FolderPlus size={18} />
                </span>
                New folder
              </button>
            ))}
        </div>

        {!isSelecting && (
          <div className={cardClass}>
            <button type="button" onClick={() => { triggerHaptic(); onOpenFolder('trash'); }} className={`${rowClass} pr-3.5`}>
              <span className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-red-500/15 text-red-700 dark:text-red-400">
                <Trash2 size={18} />
              </span>
              <span className="flex-1 font-medium">Recently Deleted</span>
              <span className="text-sm text-[#5A6E82] dark:text-[#8AA0B4]">{trashCount}</span>
              <ChevronRight size={17} className="text-[#8A9BA8] dark:text-[#6E8092]" />
            </button>
          </div>
        )}
      </div>

      {isSelecting && (
        <div className="px-4 py-3 border-t border-apple-border dark:border-apple-borderDark shrink-0">
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => {
              triggerHaptic();
              setDeleting({ ids: selectedIds });
            }}
            className="w-full h-11 rounded-xl flex items-center justify-center gap-2 text-sm font-semibold text-red-700 dark:text-red-400 bg-red-500/10 disabled:opacity-40"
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
            className={`relative w-full rounded-t-3xl bg-[#EFE7D8] dark:bg-[#131B24] p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3 ${
              isSheetReady ? '' : 'pointer-events-none'
            }`}
          >
            <p className="px-1 text-base font-semibold truncate text-[#1C2B36] dark:text-[#E8EEF3]">{actionFolder.name}</p>
            <div className={cardClass}>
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
              className="w-full h-12 rounded-2xl bg-[#FAF6EF] dark:bg-[#1C2733] text-[15px] font-semibold text-[#3B4D5E] dark:text-[#CBD8E3]"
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
