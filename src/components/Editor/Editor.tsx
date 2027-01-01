import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Underline from '@tiptap/extension-underline';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import { RotateCcw, Trash2, Search, ChevronUp, ChevronDown, X, Plus, Edit3, Lock, Eye, EyeOff, Fingerprint, BookmarkPlus, Folder as FolderIcon } from 'lucide-react';

import { useNotes } from '../../store/NotesContext';
import { CurrentChecklist } from '../Mobile/CurrentChecklist';
import { formatEdited } from '../../utils/dateUtils';
import { triggerHaptic } from '../../utils/haptics';
import { isTouchDevice } from '../../utils/device';
import { getHistoryShortcut } from '../../utils/historyShortcut';
import { Capacitor } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { EditorToolbar } from './EditorToolbar';
import { InNoteCanvas, DrawingToolType } from '../Drawing/InNoteCanvas';
import { ImageMarkupModal } from '../Drawing/ImageMarkupModal';
import { MathBlock, isLatexFormula } from '../../extensions/MathExtension';
import { CustomCodeBlock } from '../../extensions/CodeBlockExtension';
import { NoteLink } from '../../extensions/LinkExtension';
import { NoteImage } from '../../extensions/ImageExtension';
import { isSafeLink, openLink } from '../../utils/links';
import { LinkMenu, LinkModal, OpenedLink } from './LinkTools';
import { DeviceUnlock, getDeviceUnlock } from '../../utils/noteKeys';
import { compressImageFile } from '../../utils/imageCompressor';
import { ChecklistEditor } from './ChecklistEditor';
import { ConfirmDeleteModal } from '../common/ConfirmDeleteModal';
import { isChecklistNote, hasRichNoteContent } from '../../utils/storage';
import { parseChecklist } from '../../utils/checklistHtml';
import { findMatches } from '../../utils/textSearch';
import type { Note } from '../../types/note';

const activeNoteModuleRef = { current: null as Note | null };

/**
 * CustomTaskItem: Toggles checkbox without opening virtual keyboard or stealing cursor focus
 * unless the editor was already focused (e.g. user already open with keyboard).
 */
const CustomTaskItem = TaskItem.extend({
  addNodeView() {
    return ({ node, HTMLAttributes, getPos, editor }) => {
      const listItem = document.createElement('li');
      const checkboxWrapper = document.createElement('label');
      const checkboxStyler = document.createElement('span');
      const checkbox = document.createElement('input');
      const content = document.createElement('div');
      content.style.flex = '1 1 auto';
      content.style.minWidth = '1px';
      content.style.minHeight = '1.5rem';

      const updateA11Y = () => {
        checkbox.ariaLabel =
          this.options.a11y?.checkboxLabel?.(node, checkbox.checked) ||
          `Task item checkbox for ${node.textContent || 'empty task item'}`;
      };

      updateA11Y();

      checkboxWrapper.contentEditable = 'false';
      checkbox.type = 'checkbox';
      checkbox.tabIndex = -1;

      // Stop propagation so clicking checkbox does not trigger outer container or editor focus listeners
      const stopBubbling = (event: Event) => {
        event.stopPropagation();
      };

      checkboxWrapper.addEventListener('click', stopBubbling);
      checkboxWrapper.addEventListener('touchstart', stopBubbling, { passive: true });
      checkboxWrapper.addEventListener('touchend', stopBubbling);
      checkboxWrapper.addEventListener('pointerdown', stopBubbling);

      // Prevent mousedown from causing contenteditable / input to steal cursor focus
      checkboxWrapper.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      checkbox.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      checkbox.addEventListener('click', stopBubbling);

      checkbox.addEventListener('change', (event) => {
        triggerHaptic();

        if (!editor.isEditable && !this.options.onReadOnlyChecked) {
          checkbox.checked = !checkbox.checked;
          return;
        }

        const { checked } = event.target as any;

        if (editor.isEditable && typeof getPos === 'function') {
          const isMobile =
            Capacitor.isNativePlatform() ||
            /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
            ('ontouchstart' in window && window.innerWidth < 768);

          // Find the scroll container and capture current scroll position
          const scrollContainer = listItem.closest('.overflow-y-auto') as HTMLElement | null;
          const targetScrollTop = scrollContainer
            ? scrollContainer.scrollTop
            : (window.scrollY || document.documentElement.scrollTop);

          const wasFocused = editor.isFocused;
          let chain = editor.chain();

          // Only refocus on desktop platforms where this behavior is expected
          // NEVER refocus on mobile, so the viewport never scrolls away to an off-screen cursor
          if (!isMobile && wasFocused) {
            chain = chain.focus(undefined, { scrollIntoView: false });
          }

          chain
            .command(({ tr }) => {
              const position = getPos();
              if (typeof position !== 'number') {
                return false;
              }
              const currentNode = tr.doc.nodeAt(position);
              if (!currentNode) return false;

              const resolved = tr.doc.resolve(position);
              const parentList = resolved.parent;

              // In standard notes, keep checklist items strictly in place (do not move to bottom)
              tr.setNodeMarkup(position, undefined, {
                ...currentNode.attrs,
                checked,
              });
              return true;
            })
            .run();

          if (isMobile) {
            // On mobile, blur the editor so no off-screen caret pulls the view back
            editor.commands.blur();

            if (
              document.activeElement &&
              (document.activeElement === checkbox ||
                document.activeElement.classList.contains('ProseMirror') ||
                document.activeElement.tagName === 'INPUT')
            ) {
              (document.activeElement as HTMLElement).blur();
            }

            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
              sel.removeAllRanges();
            }

            // Lock scroll position immediately and in animation frames to prevent any browser scroll jump
            if (scrollContainer) {
              scrollContainer.scrollTop = targetScrollTop;
              requestAnimationFrame(() => {
                scrollContainer.scrollTop = targetScrollTop;
              });
              setTimeout(() => {
                scrollContainer.scrollTop = targetScrollTop;
              }, 40);
            } else {
              window.scrollTo(0, targetScrollTop);
              requestAnimationFrame(() => {
                window.scrollTo(0, targetScrollTop);
              });
            }
          } else if (!wasFocused) {
            // Desktop when not previously focused
            if (
              document.activeElement &&
              (document.activeElement === checkbox ||
                document.activeElement.classList.contains('ProseMirror') ||
                document.activeElement.tagName === 'INPUT')
            ) {
              (document.activeElement as HTMLElement).blur();
            }
          }
        }

        if (!editor.isEditable && this.options.onReadOnlyChecked) {
          if (!this.options.onReadOnlyChecked(node, checked)) {
            checkbox.checked = !checkbox.checked;
          }
        }
      });

      Object.entries(this.options.HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, value);
      });

      listItem.dataset.checked = String(node.attrs.checked);
      checkbox.checked = Boolean(node.attrs.checked);

      checkboxWrapper.append(checkbox, checkboxStyler);
      listItem.append(checkboxWrapper, content);

      Object.entries(HTMLAttributes).forEach(([key, value]) => {
        listItem.setAttribute(key, value);
      });

      return {
        dom: listItem,
        contentDOM: content,
        update: (updatedNode) => {
          if (updatedNode.type !== this.type) {
            return false;
          }

          listItem.dataset.checked = String(updatedNode.attrs.checked);
          checkbox.checked = Boolean(updatedNode.attrs.checked);
          updateA11Y();

          return true;
        },
      };
    };
  },
});

/**
 * EnforceTitleExtension:
 * Enforces that the first line of every note is ALWAYS an h1 heading (the note title).
 * When backspace or delete is pressed in an empty title or at pos 0, it stays an h1 heading
 * instead of reverting to normal paragraph text.
 */
const EnforceTitleExtension = Extension.create({
  name: 'enforceTitle',

  addKeyboardShortcuts() {
    return {
      Backspace: ({ editor }) => {
        const { state } = editor;
        const { selection, doc } = state;
        const { $from, empty } = selection;
        const isChecklist = isChecklistNote(activeNoteModuleRef.current);

        // If cursor/selection is within the first document node (the title heading)
        if ($from.index(0) === 0) {
          const firstNode = doc.firstChild;
          if (firstNode && firstNode.type.name === 'heading') {
            // If the heading is completely empty, prevent deleting block or turning to paragraph
            if (firstNode.textContent.length === 0) {
              return true;
            }
            // If cursor is at the very beginning of the heading and selection is collapsed
            if ($from.parentOffset === 0 && empty) {
              return true;
            }
          }
        }

        // STRICT CHECKLIST FILE BACKSPACE RULES
        if (isChecklist) {
          let taskItemDepth = -1;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type.name === 'taskItem') {
              taskItemDepth = d;
              break;
            }
          }

          if (taskItemDepth > 0) {
            const taskListDepth = taskItemDepth - 1;
            const taskIndex = $from.index(taskListDepth);
            const currentTaskNode = $from.node(taskItemDepth);
            const isFirstTask = taskIndex === 0;
            const isAtStart = $from.parentOffset === 0;
            const isEmpty = currentTaskNode.textContent.trim().length === 0;

            // 1. First checkbox: do NOT delete it, do NOT turn into paragraph, do NOT jump into heading
            if (isFirstTask) {
              if (empty && (isAtStart || isEmpty)) {
                return true;
              }
              return false;
            }

            // 2. Any checkbox except the first one:
            if (!isFirstTask && empty) {
              if (isEmpty) {
                // Delete this entire empty checkbox and move cursor to the end of the previous checklist item!
                const fromPos = $from.before(taskItemDepth);
                const toPos = $from.after(taskItemDepth);
                const targetPos = Math.max(1, fromPos - 1);
                const tr = state.tr.delete(fromPos, toPos);
                tr.setSelection(Selection.near(tr.doc.resolve(targetPos), -1));
                editor.view.dispatch(tr.scrollIntoView());
                return true;
              } else if (isAtStart) {
                // Cursor at start of non-empty checkbox: merge text into previous checklist item
                const fromPos = $from.before(taskItemDepth);
                const toPos = $from.after(taskItemDepth);
                const targetPos = Math.max(1, fromPos - 2);

                let inlineContent: any = null;
                currentTaskNode.forEach((child: any) => {
                  if (child.isTextblock && child.content.size > 0) {
                    inlineContent = child.content;
                  }
                });

                let tr = state.tr.delete(fromPos, toPos);
                if (inlineContent) {
                  tr = tr.insert(targetPos, inlineContent);
                }
                tr.setSelection(Selection.near(tr.doc.resolve(targetPos), 1));
                editor.view.dispatch(tr.scrollIntoView());
                return true;
              }
            }
          }
        }

        // Standard notes: lift list item cleanly to remove bullet/checkbox
        if (!isChecklist && empty && $from.parentOffset === 0) {
          for (let d = $from.depth; d > 0; d--) {
            const node = $from.node(d);
            if (node.type.name === 'listItem') {
              return editor.chain().focus().liftListItem('listItem').run();
            }
            if (node.type.name === 'taskItem') {
              const res = editor.chain().focus().liftListItem('taskItem').run();
              if (res) return true;
              return editor.chain().focus().liftListItem('taskItem').clearNodes().run();
            }
          }
        }

        // Check if cursor is directly inside a list item or table container
        let insideExcludedContainer = false;
        for (let d = $from.depth; d > 0; d--) {
          const n = $from.node(d).type.name;
          if (n === 'listItem' || n === 'taskItem' || n === 'tableCell' || n === 'tableHeader') {
            insideExcludedContainer = true;
            break;
          }
        }

        // When pressing backspace at start of a textblock outside list items:
        if (!insideExcludedContainer && empty && $from.parentOffset === 0 && $from.pos > 1 && $from.index(0) > 0) {
          const parentNode = $from.parent;
          const isParentEmpty = parentNode.textContent.trim().length === 0;
          const blockStart = $from.before();
          const blockEnd = $from.after();
          const resolvedBefore = doc.resolve(blockStart);
          const prevNode = resolvedBefore.nodeBefore;

          // 1. If current block is completely empty (e.g. 2nd backspace after lifting a checkbox/bullet or empty paragraph):
          // cleanly delete it and move cursor to the end of the previous block (checkbox, text, heading, table)
          if (isParentEmpty) {
            const tr = state.tr.delete(blockStart, blockEnd);
            const resolved = tr.doc.resolve(Math.max(1, blockStart - 1));
            tr.setSelection(Selection.near(resolved, -1));
            editor.view.dispatch(tr.scrollIntoView());
            return true;
          }

          // 2. If current block has text and is preceded by a taskList:
          // merge its text into the preceding checklist item without letting ProseMirror joinBackward convert it into a taskItem!
          if (prevNode && prevNode.type.name === 'taskList') {
            const inlineContent = parentNode.content;
            let tr = state.tr.delete(blockStart, blockEnd);
            const resolved = tr.doc.resolve(Math.max(1, blockStart - 1));
            const targetPos = Selection.near(resolved, -1).from;
            if (inlineContent.size > 0) {
              tr = tr.insert(targetPos, inlineContent);
            }
            tr.setSelection(TextSelection.create(tr.doc, targetPos));
            editor.view.dispatch(tr.scrollIntoView());
            return true;
          }
        }

        return false;
      },
      Enter: ({ editor }) => {
        if (isChecklistNote(activeNoteModuleRef.current)) {
          const { state } = editor;
          const { selection, doc } = state;
          const { $from, empty } = selection;

          // If in heading: move down to first task item
          if ($from.index(0) === 0) {
            let firstTaskPos = -1;
            doc.descendants((node, pos) => {
              if (firstTaskPos === -1 && node.type.name === 'taskItem') {
                firstTaskPos = pos;
              }
            });
            if (firstTaskPos !== -1) {
              editor.chain().focus().setTextSelection(firstTaskPos + 2).run();
              return true;
            }
          }

          // If inside a taskItem:
          let taskItemDepth = -1;
          for (let d = $from.depth; d > 0; d--) {
            if ($from.node(d).type.name === 'taskItem') {
              taskItemDepth = d;
              break;
            }
          }

          if (taskItemDepth > 0) {
            const taskNode = $from.node(taskItemDepth);
            const isEmpty = taskNode.textContent.trim().length === 0;

            // If empty, do not convert to a paragraph! Keep it as a checklist item.
            if (empty && isEmpty) {
              return true;
            }

            // Split into new checklist item below
            return editor.chain().focus().splitListItem('taskItem').run();
          }
        }
        return false;
      },
      Delete: ({ editor }) => {
        const { state } = editor;
        const { selection, doc } = state;
        const { $from } = selection;

        if (isChecklistNote(activeNoteModuleRef.current)) {
          // If in heading at the end: prevent forward delete from joining checklist into heading
          if ($from.index(0) === 0) {
            const headingNode = doc.firstChild;
            if (headingNode && $from.parentOffset >= headingNode.content.size) {
              return true;
            }
          }
        }

        if ($from.index(0) === 0) {
          const firstNode = doc.firstChild;
          if (firstNode && firstNode.type.name === 'heading' && firstNode.textContent.length === 0) {
            return true;
          }
        }
        return false;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, oldState, newState) {
          const docChanged = transactions.some((tr) => tr.docChanged);
          if (!docChanged) return null;

          const { doc, tr, schema } = newState;
          const headingType = schema.nodes.heading;
          if (!headingType) return null;

          const firstNode = doc.firstChild;

          // If document is completely empty, insert an h1 heading
          if (!firstNode) {
            tr.insert(0, headingType.create({ level: 1 }));
            return tr;
          }

          // If first child is not an h1 heading, convert it to h1 heading
          if (firstNode.type.name !== 'heading' || firstNode.attrs.level !== 1) {
            tr.setNodeMarkup(0, headingType, { level: 1 });
            return tr;
          }

          // If the document ends with a table, image, or mathBlock, automatically append an empty paragraph after it
          const last = doc.lastChild;
          if (last && (last.type.name === 'table' || last.type.name === 'image' || last.type.name === 'mathBlock')) {
            const paragraphType = schema.nodes.paragraph;
            if (paragraphType) {
              tr.insert(doc.content.size, paragraphType.create());
              return tr;
            }
          }

          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});

const searchHighlightPluginKey = new PluginKey('searchHighlight');

const SearchHighlightExtension = Extension.create({
  name: 'searchHighlight',

  addStorage() {
    return {
      searchTerm: '',
      currentIndex: 0,
      matches: [] as { from: number; to: number }[],
    };
  },

  addProseMirrorPlugins() {
    const extension = this;

    return [
      new Plugin({
        key: searchHighlightPluginKey,
        state: {
          init() {
            return DecorationSet.empty;
          },
          apply(tr, oldSet, oldState, newState) {
            const meta = tr.getMeta(searchHighlightPluginKey);
            if (meta) {
              if (typeof meta.searchTerm === 'string') {
                extension.storage.searchTerm = meta.searchTerm;
              }
              if (typeof meta.currentIndex === 'number') {
                extension.storage.currentIndex = meta.currentIndex;
              }
            }

            const term = (extension.storage.searchTerm || '').trim().toLowerCase();
            if (!term) {
              extension.storage.matches = [];
              return DecorationSet.empty;
            }

            const matches: { from: number; to: number }[] = [];
            newState.doc.descendants((node, pos) => {
              if (node.isText && node.text) {
                const text = node.text.toLowerCase();
                let index = 0;
                while ((index = text.indexOf(term, index)) !== -1) {
                  matches.push({ from: pos + index, to: pos + index + term.length });
                  index += term.length;
                }
              }
            });

            extension.storage.matches = matches;
            const currentIndex = extension.storage.currentIndex || 0;

            const decorations = matches.map((m, i) => {
              const isActive = i === currentIndex;
              return Decoration.inline(m.from, m.to, {
                class: isActive ? 'search-match-active' : 'search-match',
              });
            });

            return DecorationSet.create(newState.doc, decorations);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

interface EditorProps {
  showToolbar: boolean;
  onRegisterToggleChecklist: (fn: () => void) => void;
  /** Open with the pen selected (a new drawing) */
  startDrawing?: boolean;
}

export const Editor: React.FC<EditorProps> = ({ showToolbar, onRegisterToggleChecklist, startDrawing = false }) => {
  const {
    activeNote,
    folders,
    createNote,
    updateNote,
    restoreNote,
    permanentlyDeleteNote,
    searchQuery,
    setSearchQuery,
    theme,
    unlockedNoteIds,
    unlockNote,
    unlockNoteWithBiometrics,
    sharedPreviewNote,
    saveSharedPreviewToNotes,
    dismissSharedPreview,
    selectedFolderId,
    isSelectionMode,
    pinnedNotes,
    unpinnedNotes,
  } = useNotes();

  const isSharedPreview = Boolean(sharedPreviewNote && activeNote?.id === sharedPreviewNote.id);
  const isNoteLocked = Boolean(activeNote?.isLocked && !unlockedNoteIds.has(activeNote.id));

  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const [editorMatches, setEditorMatches] = useState(0);

  // Note in-editor unlock state
  const [unlockPasswordInput, setUnlockPasswordInput] = useState('');
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [unlockError, setUnlockError] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [deviceUnlock, setDeviceUnlock] = useState<DeviceUnlock | null>(null);

  useEffect(() => {
    let isCurrent = true;
    setDeviceUnlock(null);
    if (activeNote && isNoteLocked) getDeviceUnlock(activeNote.id).then((found) => isCurrent && setDeviceUnlock(found));
    return () => {
      isCurrent = false;
    };
  }, [activeNote?.id, isNoteLocked]);

  const handleEditorBiometricUnlock = async () => {
    if (!activeNote) return;
    setUnlockError('');
    setIsUnlocking(true);
    try {
      const ok = await unlockNoteWithBiometrics(activeNote.id);
      if (!ok) {
        setUnlockError("That didn't work. Enter the note's password instead.");
      }
    } catch (_) {
      setUnlockError("That didn't work. Enter the note's password instead.");
    } finally {
      setIsUnlocking(false);
    }
  };

  useEffect(() => {
    setUnlockPasswordInput('');
    setUnlockError('');
    setShowUnlockPassword(false);
    hasShownSavePromptRef.current = false;
    setShowSaveRequiredPopup(false);
  }, [activeNote?.id]);

  const [showSaveRequiredPopup, setShowSaveRequiredPopup] = useState(false);
  const hasShownSavePromptRef = useRef(false);

  const triggerSaveRequiredNotice = useCallback(() => {
    if (!isSharedPreview) return;
    if (hasShownSavePromptRef.current) return;
    hasShownSavePromptRef.current = true;
    triggerHaptic();
    setShowSaveRequiredPopup(true);
    setTimeout(() => {
      setShowSaveRequiredPopup(false);
    }, 4500);
  }, [isSharedPreview]);

  // Listen for typing attempts while in shared preview
  useEffect(() => {
    if (!isSharedPreview) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Escape' || e.key === 'Tab') return;
      triggerSaveRequiredNotice();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSharedPreview, triggerSaveRequiredNotice]);

  // Pure checklist mode: strictly checkboxes, no drawing, no complex formatters (never applies to rich notes)
  const isChecklistFile = isChecklistNote(activeNote) && !hasRichNoteContent(activeNote?.content);

  // Checklists have their own editor, which marks the matches itself
  const checklistMatches = useMemo(() => {
    if (!isChecklistFile || !activeNote || !searchQuery.trim()) return 0;
    const { title, tasks } = parseChecklist(activeNote.content, activeNote.title || 'To-Do List');
    return [title, ...tasks.map((t) => t.text)].reduce((sum, text) => sum + findMatches(text, searchQuery).length, 0);
  }, [isChecklistFile, activeNote?.content, activeNote?.title, searchQuery]);
  const totalMatches = isChecklistFile ? checklistMatches : editorMatches;
  useEffect(() => {
    if (isChecklistFile) setCurrentMatchIndex(0);
  }, [isChecklistFile, activeNote?.id, searchQuery]);
  // Ticking off or editing a match can leave fewer of them
  useEffect(() => {
    if (isChecklistFile) setCurrentMatchIndex((i) => Math.min(i, Math.max(0, checklistMatches - 1)));
  }, [isChecklistFile, checklistMatches]);

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNote || !unlockPasswordInput) return;
    setUnlockError('');
    setIsUnlocking(true);
    try {
      const ok = await unlockNote(activeNote.id, unlockPasswordInput);
      if (ok) {
        setUnlockPasswordInput('');
      } else {
        setUnlockError('Incorrect password. Please try again.');
      }
    } catch (_) {
      setUnlockError('Failed to unlock note');
    } finally {
      setIsUnlocking(false);
    }
  };

  // Samsung Notes Seamless In-Note Stylus Drawing State with Independent Persistent Sizes/Colors
  const [isPenMode, setIsPenMode] = useState(startDrawing);
  const [activeDrawingTool, setActiveDrawingTool] = useState<DrawingToolType>('pen');

  // Checklist files strictly disable pen and drawing mode
  useEffect(() => {
    if (isChecklistFile && isPenMode) {
      setIsPenMode(false);
    }
  }, [isChecklistFile, isPenMode]);

  const [penSize, setPenSize] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('texo_pen_size');
      return saved ? parseFloat(saved) : 2.5;
    } catch (_) {
      return 2.5;
    }
  });

  const [penColor, setPenColor] = useState<string>(() => {
    try {
      return localStorage.getItem('texo_pen_color') || (theme === 'dark' ? '#E8EEF3' : '#213A50');
    } catch (_) {
      return theme === 'dark' ? '#E8EEF3' : '#213A50';
    }
  });

  const [highlighterSize, setHighlighterSize] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('texo_highlighter_size');
      return saved ? parseFloat(saved) : 16;
    } catch (_) {
      return 16;
    }
  });

  const [highlighterColor, setHighlighterColor] = useState<string>(() => {
    try {
      return localStorage.getItem('texo_highlighter_color') || '#FACC15';
    } catch (_) {
      return '#FACC15';
    }
  });

  const [eraserSize, setEraserSize] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('texo_eraser_size');
      return saved ? parseFloat(saved) : 8;
    } catch (_) {
      return 8;
    }
  });

  const handlePenSizeChange = (sz: number) => {
    setPenSize(sz);
    try { localStorage.setItem('texo_pen_size', String(sz)); } catch (_) { }
  };

  const handlePenColorChange = (col: string) => {
    setPenColor(col);
    try { localStorage.setItem('texo_pen_color', col); } catch (_) { }
  };

  const handleHighlighterSizeChange = (sz: number) => {
    setHighlighterSize(sz);
    try { localStorage.setItem('texo_highlighter_size', String(sz)); } catch (_) { }
  };

  const handleHighlighterColorChange = (col: string) => {
    setHighlighterColor(col);
    try { localStorage.setItem('texo_highlighter_color', col); } catch (_) { }
  };

  const handleEraserSizeChange = (sz: number) => {
    setEraserSize(sz);
    try { localStorage.setItem('texo_eraser_size', String(sz)); } catch (_) { }
  };

  const currentDrawingSize =
    activeDrawingTool === 'highlighter'
      ? highlighterSize
      : activeDrawingTool === 'partial_eraser' ||
        activeDrawingTool === 'stroke_eraser' ||
        activeDrawingTool === 'eraser'
        ? eraserSize
        : penSize;

  const currentDrawingColor =
    activeDrawingTool === 'highlighter' ? highlighterColor : penColor;

  const [stylusOnly, setStylusOnly] = useState<boolean>(() => {
    try {
      return localStorage.getItem('texo_stylus_only') === 'true';
    } catch (_) {
      return false;
    }
  });
  const manualFingerOverrideRef = useRef(false);
  const [canDrawingUndo, setCanDrawingUndo] = useState(false);
  const [canDrawingRedo, setCanDrawingRedo] = useState(false);
  const [drawingUndoTrigger, setDrawingUndoTrigger] = useState(0);
  const [drawingRedoTrigger, setDrawingRedoTrigger] = useState(0);
  const [drawingClearTrigger, setDrawingClearTrigger] = useState(0);
  const [showClearDrawingsConfirm, setShowClearDrawingsConfirm] = useState(false);
  const hasDrawings = Boolean(activeNote?.drawingStrokes && activeNote.drawingStrokes !== '[]');

  // Never let an open confirmation apply to a different note
  useEffect(() => {
    setShowClearDrawingsConfirm(false);
  }, [activeNote?.id]);

  // Editor scroll container ref to reset scroll position on note change
  const editorScrollContainerRef = useRef<HTMLDivElement>(null);

  // Long-press / context menu state for Images, Tables and Math Formulas
  const [contextMenu, setContextMenu] = useState<{
    type: 'image' | 'table' | 'math';
    targetEl: HTMLElement;
  } | null>(null);
  const [markupTarget, setMarkupTarget] = useState<{
    el: HTMLImageElement;
    src: string;
    strokes?: string | null;
  } | null>(null);

  // Undo / redo drawings from the keyboard (typing mode is handled by TipTap itself)
  const canUseDrawingShortcuts =
    isPenMode &&
    Boolean(activeNote && !activeNote.isTrash) &&
    !isNoteLocked &&
    !isSharedPreview &&
    !isChecklistFile &&
    !markupTarget &&
    !showClearDrawingsConfirm;

  useEffect(() => {
    if (!canUseDrawingShortcuts) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const action = getHistoryShortcut(e);
      if (!action) return;
      // The desktop and mobile layouts each mount an editor; only the visible one responds
      if (!editorScrollContainerRef.current?.offsetParent) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      if (action === 'redo') setDrawingRedoTrigger((c) => c + 1);
      else setDrawingUndoTrigger((c) => c + 1);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUseDrawingShortcuts]);

  const handleSaveMarkup = (newBase64: string, strokesJson: string) => {
    if (!markupTarget || !editor) return;
    try {
      let replaced = false;
      editor.state.doc.descendants((node, pos) => {
        if (replaced) return false;
        if (node.type.name === 'image') {
          const dom = editor.view.nodeDOM(pos);
          const targetImg = markupTarget.el;
          if (
            dom === targetImg ||
            (dom && ((dom as HTMLElement) === targetImg || (dom as HTMLElement).querySelector('img') === targetImg))
          ) {
            editor
              .chain()
              .focus()
              .setNodeSelection(pos)
              .updateAttributes('image', {
                src: newBase64,
                'data-strokes': strokesJson,
              })
              .run();
            replaced = true;
            return false;
          }
        }
        return true;
      });

      if (!replaced) {
        markupTarget.el.src = newBase64;
        markupTarget.el.setAttribute('data-strokes', strokesJson);
      }
    } catch (_) {
      markupTarget.el.src = newBase64;
      markupTarget.el.setAttribute('data-strokes', strokesJson);
    }
    setMarkupTarget(null);
  };
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);

  // Reset scroll position to top whenever switching notes
  useEffect(() => {
    if (editorScrollContainerRef.current) {
      editorScrollContainerRef.current.scrollTop = 0;
    }
  }, [activeNote?.id]);

  // Track drag vs click for text selection so dragging fast to the start doesn't clear selection
  const isMouseSelectingRef = useRef(false);
  const mouseDownCoordsRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const handleGlobalMouseUp = () => {
      setTimeout(() => {
        isMouseSelectingRef.current = false;
        mouseDownCoordsRef.current = null;
      }, 50);
    };
    window.addEventListener('mouseup', handleGlobalMouseUp);
    return () => window.removeEventListener('mouseup', handleGlobalMouseUp);
  }, []);

  const handleContainerMouseDown = (e: React.MouseEvent) => {
    mouseDownCoordsRef.current = { x: e.clientX, y: e.clientY };
    isMouseSelectingRef.current = false;
  };

  const handleContainerMouseMove = (e: React.MouseEvent) => {
    if (mouseDownCoordsRef.current && (e.buttons & 1) === 1) {
      const dx = Math.abs(e.clientX - mouseDownCoordsRef.current.x);
      const dy = Math.abs(e.clientY - mouseDownCoordsRef.current.y);
      if (dx > 4 || dy > 4) {
        isMouseSelectingRef.current = true;
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || isPenMode) return;
    const touch = e.touches[0];
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;

    const img = target.closest('img') || (target.tagName === 'IMG' ? target : null);
    const table = target.closest('table');
    const math = target.closest('.katex-math-block') || target.closest('[data-type="math-block"]');
    if (!img && !table && !math) return;

    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };

    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      triggerHaptic();
      setContextMenu({
        type: img ? 'image' : table ? 'table' : 'math',
        targetEl: (img || table || math) as HTMLElement,
      });
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartPosRef.current || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - touchStartPosRef.current.x);
    const dy = Math.abs(touch.clientY - touchStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPosRef.current = null;
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (isPenMode) return;
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;

    const img = target.closest('img') || (target.tagName === 'IMG' ? target : null);
    const table = target.closest('table');
    const math = target.closest('.katex-math-block') || target.closest('[data-type="math-block"]');
    if (img || table || math) {
      e.preventDefault();
      triggerHaptic();
      setContextMenu({
        type: img ? 'image' : table ? 'table' : 'math',
        targetEl: (img || table || math) as HTMLElement,
      });
    }
  };

  const handleToggleStylusOnly = () => {
    setStylusOnly((prev) => {
      const next = !prev;
      if (!next) {
        manualFingerOverrideRef.current = true;
      } else {
        manualFingerOverrideRef.current = false;
      }
      try {
        localStorage.setItem('texo_stylus_only', String(next));
      } catch (_) { }
      return next;
    });
  };

  const handleStylusDetected = () => {
    if (!stylusOnly && !manualFingerOverrideRef.current) {
      setStylusOnly(true);
      try {
        localStorage.setItem('texo_stylus_only', 'true');
      } catch (_) { }
    }
  };

  // Keep drawing color contrasting with theme changes if user hasn't customized it
  useEffect(() => {
    if (theme === 'dark' && penColor === '#213A50') {
      setPenColor('#E8EEF3');
    } else if (theme === 'light' && penColor === '#E8EEF3') {
      setPenColor('#213A50');
    }
  }, [theme]);

  // Compute container min-height so strokes never get clipped and space dynamically expands
  const containerMinHeight = useMemo(() => {
    let maxY = 0;
    if (activeNote?.drawingStrokes) {
      try {
        const parsed = JSON.parse(activeNote.drawingStrokes);
        if (Array.isArray(parsed)) {
          for (const stroke of parsed) {
            for (const pt of stroke.points) {
              if (pt.y > maxY) maxY = pt.y;
            }
          }
        }
      } catch (_) { }
    }
    return maxY > 0 ? Math.ceil(maxY + 60) : 0;
  }, [activeNote?.drawingStrokes]);

  const isUpdatingRef = useRef(false);
  const missedEditRef = useRef(false);
  const editorLoadedNoteIdRef = useRef<string | null>(null);
  const activeNoteRef = useRef(activeNote);
  activeNoteRef.current = activeNote;
  activeNoteModuleRef.current = activeNote;

  const [openedLink, setOpenedLink] = useState<OpenedLink | null>(null);
  const [linkToEdit, setLinkToEdit] = useState<{ from: number; to: number; href: string; text: string } | null>(null);
  const editLinkRef = useRef<() => void>(() => {});

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        heading: {
          levels: [1, 2, 3],
        },
      }),
      CustomCodeBlock,
      EnforceTitleExtension,
      Underline,
      Highlight.configure({ multicolor: false }),
      TaskList,
      CustomTaskItem.configure({
        nested: true,
      }),
      Table.configure({
        resizable: true,
        HTMLAttributes: {
          class: 'tiptap-table',
        },
      }),
      TableRow,
      TableHeader,
      TableCell,
      MathBlock,
      Placeholder.configure({
        placeholder: ({ pos }) => {
          if (pos === 0) {
            return 'Title';
          }
          return '';
        },
        emptyNodeClass: 'is-empty-node',
        emptyEditorClass: 'is-editor-empty',
      }),
      NoteImage,
      NoteLink.configure({ onEdit: () => editLinkRef.current() }),
      SearchHighlightExtension,
    ],
    content: activeNote ? activeNote.content : '',
    editable: Boolean(activeNote && !activeNote.isTrash),
    editorProps: {
      attributes: {
        class: 'focus:outline-none min-h-[140px] cursor-text select-text',
      },
      handlePaste: (view, event) => {
        const target = event.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          return false;
        }

        // 1. Intercept pasted image files: automatically compress & downscale to keep note storage tiny
        const items = event.clipboardData?.items;
        if (items) {
          for (let i = 0; i < items.length; i++) {
            const item = items[i];
            if (item.type.startsWith('image/')) {
              const file = item.getAsFile();
              if (file) {
                event.preventDefault();
                compressImageFile(file, 1200, 0.82).then((compressedSrc) => {
                  if (compressedSrc) {
                    const node = view.state.schema.nodes.image?.create({ src: compressedSrc });
                    if (node) {
                      const tr = view.state.tr.replaceSelectionWith(node);
                      view.dispatch(tr);
                    }
                  }
                });
                return true;
              }
            }
          }
        }

        // 2. Intercept LaTeX formulas
        const text = event.clipboardData?.getData('text/plain');
        if (text && isLatexFormula(text)) {
          event.preventDefault();
          const clean = text.trim().replace(/^(\$\$|\\\[|\\\()|(\$\$|\\\]|\\\))$/g, '').trim();
          const mathType = view.state.schema.nodes.mathBlock;
          if (mathType) {
            const tr = view.state.tr.replaceSelectionWith(mathType.create({ latex: clean }));
            view.dispatch(tr);
            return true;
          }
        }
        return false;
      },
      handleDrop: (view, event) => {
        // Intercept dropped images: compress before inserting
        const files = event.dataTransfer?.files;
        if (files && files.length > 0) {
          for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.type.startsWith('image/')) {
              event.preventDefault();
              const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
              compressImageFile(file, 1200, 0.82).then((compressedSrc) => {
                if (compressedSrc) {
                  const node = view.state.schema.nodes.image?.create({ src: compressedSrc });
                  if (node) {
                    const tr = coordinates
                      ? view.state.tr.insert(coordinates.pos, node)
                      : view.state.tr.replaceSelectionWith(node);
                    view.dispatch(tr);
                  }
                }
              });
              return true;
            }
          }
        }
        return false;
      },
    },
    onUpdate: ({ editor, transaction }) => {
      const currentNote = activeNoteRef.current;
      // Only process when document actually changed from real user edits on the loaded TipTap note
      if (!currentNote || !transaction.docChanged) return;
      if (isUpdatingRef.current) {
        // Typed just as the text was being loaded: saved as soon as that's done
        if (editor.isFocused) missedEditRef.current = true;
        return;
      }
      // CRITICAL: Never allow an unmounted/stale TipTap instance to overwrite a ChecklistEditor note
      if (isChecklistNote(currentNote) && !hasRichNoteContent(currentNote.content)) return;
      if (editorLoadedNoteIdRef.current !== currentNote.id) return;

      const html = editor.getHTML();
      if (html === currentNote.content) return;

      const text = editor.getText();
      // Safety guard: Never let an unfocused/detaching editor wipe non-empty note content to empty
      if (
        !editor.isFocused &&
        text.trim().length === 0 &&
        currentNote.content &&
        currentNote.content.replace(/<[^>]*>/g, '').trim().length > 5
      ) {
        return;
      }

      // Extract title and snippet preview from text
      const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
      let title = lines.length > 0 ? lines[0].substring(0, 80) : 'New Note';
      let plainTextPreview = lines.length > 1
        ? lines.slice(1).join(' ').substring(0, 150)
        : (lines.length === 1 && lines[0] !== title ? lines[0] : 'No additional text');

      // If note has a drawing but no text lines
      if (lines.length === 0 && html.includes('<img')) {
        title = 'Drawing Note';
        plainTextPreview = '[Handwritten Drawing / Annotation]';
      }

      updateNote(currentNote.id, {
        content: html,
        title,
        plainTextPreview,
      });
    },
  });

  // Add a link to the selected text, or change the one at the cursor
  editLinkRef.current = () => {
    if (!editor?.isEditable || isChecklistFile) return;
    triggerHaptic();
    setOpenedLink(null);
    if (editor.isActive('link')) editor.commands.extendMarkRange('link');
    const { from, to, $from, $to } = editor.state.selection;
    // A link can't run across lines
    const end = $from.sameParent($to) ? to : from;
    setLinkToEdit({ from, to: end, href: editor.getAttributes('link').href || '', text: editor.state.doc.textBetween(from, end) });
  };
  useEffect(() => {
    setOpenedLink(null);
    setLinkToEdit(null);
  }, [activeNote?.id]);

  // Links: one tap shows where it goes first, while the note can be edited. Otherwise it opens.
  const handleLinkClick = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.note-link');
    if (!el || isPenMode) return;
    e.preventDefault();
    if (window.getSelection()?.toString()) return;
    e.stopPropagation();
    const href = el.dataset.url || el.getAttribute('href');
    if (!isSafeLink(href)) return;
    if (!editor?.isEditable || e.metaKey || e.ctrlKey) return openLink(href);
    const from = editor.view.posAtDOM(el, 0);
    setOpenedLink({ href, rect: el.getClientRects()[0] || el.getBoundingClientRect(), pos: el.dataset.url ? null : from });
  };

  // Register checklist toggle callback with parent
  useEffect(() => {
    if (editor) {
      onRegisterToggleChecklist(() => {
        editor.chain().focus().toggleTaskList().run();
      });
    }
  }, [editor, onRegisterToggleChecklist]);

  // Handle widget quick-add checklist event from Android home screen widget
  useEffect(() => {
    if (!editor) return;
    const handleQuickAdd = () => {
      const current = activeNoteRef.current;
      if (!current || (isChecklistNote(current) && !hasRichNoteContent(current.content))) return;
      setTimeout(() => {
        editor.chain().focus('end').splitBlock().toggleTaskList().run();
      }, 100);
    };
    window.addEventListener('editor:quick-add-checklist', handleQuickAdd);
    return () => {
      window.removeEventListener('editor:quick-add-checklist', handleQuickAdd);
    };
  }, [editor]);

  // Reset scroll position to top whenever switching notes so the new note starts cleanly from the top
  useEffect(() => {
    if (editorScrollContainerRef.current) {
      editorScrollContainerRef.current.scrollTop = 0;
    }
  }, [activeNote?.id]);

  // Update editor content and editable state when active note changes or remote sync arrives
  useEffect(() => {
    if (!editor || !activeNote) {
      editorLoadedNoteIdRef.current = null;
      return;
    }

    // Checklist notes are managed exclusively by ChecklistEditor: disable TipTap completely!
    if (isChecklistFile) {
      editorLoadedNoteIdRef.current = null;
      editor.setEditable(false);
      return;
    }

    editor.setEditable(!activeNote.isTrash && !isSharedPreview);

    let contentToLoad = activeNote.content || '<p></p>';
    // Migrate legacy notes where title was saved as <h3> to <h1> (personal notes only)
    if (!isSharedPreview && /^\s*<h3>([\s\S]*?)<\/h3>/i.test(contentToLoad)) {
      contentToLoad = contentToLoad.replace(/^\s*<h3>([\s\S]*?)<\/h3>/i, '<h1>$1</h1>');
      updateNote(activeNote.id, { content: contentToLoad, updatedAt: activeNote.updatedAt });
    }

    const currentHTML = editor.getHTML();
    if (currentHTML !== contentToLoad) {
      editorLoadedNoteIdRef.current = null;
      isUpdatingRef.current = true;

      // Preserve cursor selection if editor is focused on this device
      const isFocused = editor.isFocused;
      const { from, to } = editor.state.selection;

      editor.commands.setContent(contentToLoad, false);
      editorLoadedNoteIdRef.current = activeNote.id;

      if (isFocused) {
        try {
          const maxPos = editor.state.doc.content.size;
          editor.commands.setTextSelection({
            from: Math.min(from, maxPos),
            to: Math.min(to, maxPos),
          });
        } catch (_) { }
      }

      missedEditRef.current = false;
      const timer = setTimeout(() => {
        isUpdatingRef.current = false;
        if (missedEditRef.current) {
          missedEditRef.current = false;
          editor.emit('update', { editor, transaction: { docChanged: true } as any });
        }
      }, 60);
      return () => {
        clearTimeout(timer);
      };
    } else {
      editorLoadedNoteIdRef.current = activeNote.id;
      isUpdatingRef.current = false;
    }
  }, [activeNote?.id, activeNote?.content, activeNote?.isTrash, isChecklistFile, isSharedPreview, editor, updateNote]);

  // Dismiss cursor and blur editor when keyboard closes on mobile
  useEffect(() => {
    if (!editor) return;

    const isMobile =
      Capacitor.isNativePlatform() ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      ('ontouchstart' in window && window.innerWidth < 768);

    if (!isMobile) return;

    const dismissCursorAndBlur = () => {
      // 1. Blur TipTap editor
      editor.commands.blur();

      // 2. Blur active DOM element
      if (document.activeElement && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }

      // 3. Explicitly blur .ProseMirror element if present
      const proseMirrorEl = document.querySelector('.ProseMirror') as HTMLElement | null;
      if (proseMirrorEl) {
        proseMirrorEl.blur();
      }

      // 4. Clear any active DOM text selection range
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        sel.removeAllRanges();
      }
    };

    // Native Capacitor Keyboard listeners for Android
    let willHideHandle: any = null;
    let didHideHandle: any = null;

    if (Capacitor.isNativePlatform()) {
      Keyboard.addListener('keyboardWillHide', dismissCursorAndBlur)
        .then((handle) => {
          willHideHandle = handle;
        })
        .catch(() => { });

      Keyboard.addListener('keyboardDidHide', dismissCursorAndBlur)
        .then((handle) => {
          didHideHandle = handle;
        })
        .catch(() => { });
    }

    // VisualViewport listener for mobile browsers & WebViews
    const initialHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    let isKeyboardOpen = false;

    const handleViewportResize = () => {
      if (!window.visualViewport) return;
      const currentHeight = window.visualViewport.height;

      // If viewport shrank significantly, keyboard opened
      if (currentHeight < initialHeight - 140) {
        isKeyboardOpen = true;
      } else if (isKeyboardOpen && currentHeight >= initialHeight - 60) {
        // Keyboard just closed on mobile!
        isKeyboardOpen = false;
        dismissCursorAndBlur();
      }
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', handleViewportResize);
    }

    return () => {
      if (willHideHandle?.remove) willHideHandle.remove();
      if (didHideHandle?.remove) didHideHandle.remove();
      if (window.visualViewport) {
        window.visualViewport.removeEventListener('resize', handleViewportResize);
      }
    };
  }, [editor]);

  // Synchronize in-note search highlight with active note and search query
  useEffect(() => {
    if (!editor || editor.isDestroyed || isChecklistFile) return;
    const term = searchQuery.trim();

    const { tr } = editor.state;
    tr.setMeta(searchHighlightPluginKey, { searchTerm: term, currentIndex: 0 });
    editor.view.dispatch(tr);

    const matches = (editor.storage as any).searchHighlight?.matches || [];
    setEditorMatches(matches.length);
    setCurrentMatchIndex(0);

    if (matches.length > 0) {
      requestAnimationFrame(() => {
        // Not document.querySelector: the other layout's hidden editor has matches too
        const el = editor.isDestroyed ? null : editor.view.dom.querySelector('.search-match-active');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    }
  }, [searchQuery, editor, activeNote?.id, activeNote?.content, isChecklistFile]);

  const goToMatch = (newIndex: number) => {
    if (!editor || totalMatches === 0) return;
    const boundedIndex = (newIndex + totalMatches) % totalMatches;
    setCurrentMatchIndex(boundedIndex);
    if (isChecklistFile) return;

    const { tr } = editor.state;
    tr.setMeta(searchHighlightPluginKey, { currentIndex: boundedIndex });
    editor.view.dispatch(tr);

    requestAnimationFrame(() => {
      const el = editor.isDestroyed ? null : editor.view.dom.querySelector('.search-match-active');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  };

  const handleNextMatch = () => {
    goToMatch(currentMatchIndex + 1);
  };

  const handlePrevMatch = () => {
    goToMatch(currentMatchIndex - 1);
  };

  // Keyboard navigation for search (Enter for next, Shift+Enter for previous, Esc to close)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!searchQuery) return;

      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) {
          handlePrevMatch();
        } else {
          handleNextMatch();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setSearchQuery('');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [searchQuery, totalMatches, currentMatchIndex]);

  // Focuses or creates a clean typing line below existing content (picture, table, text) in TipTap notes
  const handleFocusOrCreateLineBelow = useCallback(() => {
    if (!editor || activeNote?.isTrash || isPenMode || isChecklistFile) return;

    // Do NOT move cursor or clear selection if user was dragging or has an active text selection
    if (isMouseSelectingRef.current) return;
    const domSel = window.getSelection();
    if (domSel && domSel.toString().length > 0) return;
    if (!editor.state.selection.empty) return;
    if (editorLoadedNoteIdRef.current !== activeNote?.id) return;

    const { state, view } = editor;
    const { doc, schema, tr } = state;
    const paragraphType = schema.nodes.paragraph;
    if (!paragraphType) return;

    const lastChild = doc.lastChild;

    // If the last child is already an empty paragraph, focus it directly
    if (lastChild && lastChild.type.name === 'paragraph' && lastChild.content.size === 0) {
      editor.chain().focus('end').run();
      return;
    }

    // If the document ends with content (text, table, image, math, checklist),
    // append an empty paragraph 1-2 lines below and place the cursor there!
    const endPos = doc.content.size;
    const newTr = tr.insert(endPos, paragraphType.create());
    view.dispatch(newTr);
    editor.chain().focus('end').run();
  }, [editor, activeNote?.id, activeNote?.isTrash, isPenMode, isChecklistFile]);

  if (!activeNote) {
    const emptyKind = selectedFolderId === 'checklists' ? 'checklist' : selectedFolderId === 'whiteboards' ? 'whiteboard' : 'note';
    const currentList =
      selectedFolderId === 'checklists' && !searchQuery.trim() && !isSelectionMode
        ? [...pinnedNotes, ...unpinnedNotes].find((n) => !n.isLocked)
        : undefined;
    return (
      <div className="flex-1 apple-paper-bg md:rounded-[26px] overflow-y-auto flex flex-col items-center justify-center text-kyoto-muted dark:text-kyoto-mutedDark select-none p-6 text-center">
        {/* Checklists: the list in use, ready to tick */}
        {currentList && (
          <div className="w-full max-w-sm mb-5 text-left">
            <CurrentChecklist key={currentList.id} note={currentList} />
          </div>
        )}
        <p className="text-sm mb-3">Select a {emptyKind} or create a new one</p>
        <button
          onClick={() => createNote()}
          className="h-9 px-4 rounded-full bg-kyoto-page dark:bg-kyoto-lineDark text-kyoto-ink dark:text-kyoto-inkDark text-[13px] font-semibold transition-transform active:scale-95"
        >
          New {emptyKind}
        </button>
      </div>
    );
  }

  const noteFolder = folders.find((f) => f.id === activeNote.folderId && !['default', 'checklists', 'trash'].includes(f.id));

  return (
    <div className="flex-1 apple-paper-bg md:rounded-[26px] phone:rounded-t-[30px] flex flex-col h-full overflow-hidden relative select-text animate-editor-enter">
      {/* Samsung Notes Toolbar (Hidden in Checklist-only mode) */}
      <EditorToolbar
        editor={editor}
        onEditLink={() => editLinkRef.current()}
        isVisible={showToolbar && !isNoteLocked && !isSharedPreview && !isChecklistFile}
        isPenMode={isPenMode}
        onTogglePenMode={(mode) => {
          setIsPenMode(mode);
          if (mode && editor) {
            editor.commands.blur();
            if (document.activeElement instanceof HTMLElement) {
              document.activeElement.blur();
            }
          }
        }}
        activeDrawingTool={activeDrawingTool}
        onChangeDrawingTool={setActiveDrawingTool}
        penColor={penColor}
        onChangePenColor={handlePenColorChange}
        penSize={penSize}
        onChangePenSize={handlePenSizeChange}
        highlighterColor={highlighterColor}
        onChangeHighlighterColor={handleHighlighterColorChange}
        highlighterSize={highlighterSize}
        onChangeHighlighterSize={handleHighlighterSizeChange}
        eraserSize={eraserSize}
        onChangeEraserSize={handleEraserSizeChange}
        stylusOnly={stylusOnly}
        onToggleStylusOnly={handleToggleStylusOnly}
        canDrawingUndo={canDrawingUndo}
        canDrawingRedo={canDrawingRedo}
        onDrawingUndo={() => setDrawingUndoTrigger((c) => c + 1)}
        onDrawingRedo={() => setDrawingRedoTrigger((c) => c + 1)}
        hasDrawings={hasDrawings}
        onDrawingClear={() => setShowClearDrawingsConfirm(true)}
      />

      {/* In-Note Search & Highlight Bar */}
      {searchQuery && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-apple-border dark:border-apple-borderDark bg-[#EFE7D8]/95 dark:bg-[#151E28]/95 backdrop-blur-md z-30 text-xs shrink-0 select-none shadow-xs">
          <div className="flex items-center space-x-2.5 min-w-0">
            <Search size={14} className="text-[#395060] dark:text-[#7EAAD0] shrink-0" />
            <span className="font-semibold text-[#1C2B36] dark:text-[#E8EEF3] truncate max-w-[130px] sm:max-w-[200px]">
              "{searchQuery}"
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[#E5DCCB] dark:bg-[#203244] text-[#5A6D7E] dark:text-[#8AA0B4] shrink-0">
              {totalMatches > 0 ? `${currentMatchIndex + 1} of ${totalMatches}` : '0 results'}
            </span>
          </div>

          <div className="flex items-center space-x-1 shrink-0">
            <button
              onClick={handlePrevMatch}
              disabled={totalMatches === 0}
              title="Previous match (Shift+Enter)"
              className="p-1 rounded hover:bg-[#E5DCCB] dark:hover:bg-[#203244] text-[#1C2B36] dark:text-[#E8EEF3] disabled:opacity-30 disabled:hover:bg-transparent transition-colors active:scale-95"
            >
              <ChevronUp size={16} />
            </button>
            <button
              onClick={handleNextMatch}
              disabled={totalMatches === 0}
              title="Next match (Enter)"
              className="p-1 rounded hover:bg-[#E5DCCB] dark:hover:bg-[#203244] text-[#1C2B36] dark:text-[#E8EEF3] disabled:opacity-30 disabled:hover:bg-transparent transition-colors active:scale-95"
            >
              <ChevronDown size={16} />
            </button>
            <div className="h-3.5 w-px bg-[#DFD3C0] dark:bg-[#243547] mx-1" />
            <button
              onClick={() => {
                setSearchQuery('');
              }}
              title="Close search (Esc)"
              className="p-1 rounded hover:bg-[#E5DCCB] dark:hover:bg-[#203244] text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 transition-colors active:scale-95"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* Shared Note In-App Preview Banner */}
      {isSharedPreview && (
        <div className="bg-[#FAF6EF] dark:bg-[#16202A] border-b border-[#DFD3C0] dark:border-[#223344] px-4 md:px-8 py-2.5 flex items-center justify-between text-xs select-none sticky top-0 z-30">
          <div className="flex items-center space-x-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-apple-yellow animate-pulse shrink-0" />
            <span className="font-semibold text-[#1C2B36] dark:text-[#E8EEF3] truncate">
              Shared Note Preview
            </span>
          </div>
          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={saveSharedPreviewToNotes}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-apple-yellow hover:bg-apple-yellowHover text-white font-semibold text-xs shadow-xs active:scale-95 transition-all cursor-pointer"
            >
              <BookmarkPlus size={14} />
              <span>Save to My Notes</span>
            </button>
            <button
              type="button"
              onClick={dismissSharedPreview}
              className="px-2.5 py-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/5 text-[#5A6E82] dark:text-[#8AA0B4] font-medium text-xs transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Save Required Notice Popup (shown only once when typing/editing in preview) */}
      {showSaveRequiredPopup && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 flex items-center space-x-2.5 px-3.5 py-2 rounded-xl bg-[#1C2B36] text-[#FAF6EF] dark:bg-[#FAF6EF] dark:text-[#1C2B36] shadow-xl border border-white/10 dark:border-black/10 text-xs animate-in fade-in slide-in-from-top-2 duration-150 select-none">
          <span className="font-medium">You have to save the note to edit it.</span>
          <button
            type="button"
            onClick={() => {
              setShowSaveRequiredPopup(false);
              saveSharedPreviewToNotes();
            }}
            className="px-2.5 py-1 rounded-lg bg-apple-yellow text-white font-semibold text-[11px] hover:bg-apple-yellowHover active:scale-95 transition-all cursor-pointer shadow-xs"
          >
            Save Now
          </button>
          <button
            type="button"
            onClick={() => setShowSaveRequiredPopup(false)}
            className="opacity-60 hover:opacity-100 p-0.5 cursor-pointer transition-opacity"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Trash Warning Banner */}
      {activeNote.isTrash && (
        <div className="bg-[#EFE7D8] dark:bg-[#16202A] border-b border-[#DFD3C0] dark:border-[#223344] px-4 md:px-8 py-2.5 flex items-center justify-between text-xs transition-colors">
          <button
            onClick={() => {
              restoreNote(activeNote.id);
            }}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-[#DFD3C0] dark:border-[#2A3E52] bg-[#FAF6EF] dark:bg-[#1C2733] hover:bg-[#E5DCCB] dark:hover:bg-[#25394C] text-[#213A50] dark:text-[#7EAAD0] font-medium transition-all shadow-xs active:scale-95"
          >
            <RotateCcw size={14} className="stroke-[2.2]" />
            <span>Restore</span>
          </button>
          <div className="hidden sm:flex items-center text-[11px] text-[#6E7E8E] dark:text-[#8AA0B4]">
            {(() => {
              const elapsed = Date.now() - (activeNote.deletedAt ?? activeNote.updatedAt);
              const daysLeft = Math.max(0, Math.ceil((7 * 24 * 60 * 60 * 1000 - elapsed) / (24 * 60 * 60 * 1000)));
              return daysLeft === 0 ? 'Deleting soon' : `${daysLeft}d left in Recently Deleted`;
            })()}
          </div>
          <button
            onClick={() => {
              permanentlyDeleteNote(activeNote.id);
            }}
            className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-500/10 dark:bg-red-950/40 hover:bg-red-500/20 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 font-medium transition-all shadow-xs active:scale-95"
          >
            <Trash2 size={14} className="stroke-[2.2]" />
            <span>Delete Permanently</span>
          </button>
        </div>
      )}

      {/* Editor Content Body or In-Editor Lock Screen */}
      {isNoteLocked ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center select-none animate-in fade-in zoom-in-95 duration-150">
          <div className="w-16 h-16 rounded-full bg-kyoto-page dark:bg-kyoto-lineDark flex items-center justify-center mb-4 text-apple-yellow dark:text-[#A8CEF0]">
            <Lock size={26} strokeWidth={1.8} />
          </div>
          <h2 className="text-2xl font-normal text-[#1C2B36] dark:text-[#E8EEF3] mb-1">
            This note is locked
          </h2>
          <p className="text-xs text-[#5A6E82] dark:text-[#8AA0B4] max-w-xs mb-5">
            Enter your password to view and edit this note.
          </p>

          <form onSubmit={handleUnlockSubmit} className="w-full max-w-xs space-y-3">
            {deviceUnlock && (
              <div>
                <button
                  type="button"
                  onClick={handleEditorBiometricUnlock}
                  disabled={isUnlocking}
                  className="w-full py-2.5 px-4 rounded-xl font-semibold text-xs bg-amber-500/10 dark:bg-amber-400/10 border border-amber-500/30 dark:border-amber-400/30 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center space-x-2 transition-all active:scale-[0.98] cursor-pointer shadow-xs mb-3"
                >
                  <Fingerprint size={16} />
                  <span>Unlock with {deviceUnlock.label}</span>
                </button>
                <div className="flex items-center my-2 text-[10px] text-[#6E8092] dark:text-[#8AA0B4]">
                  <div className="flex-1 h-px bg-[#DFD3C0] dark:bg-[#2C4054]" />
                  <span className="px-2">or password</span>
                  <div className="flex-1 h-px bg-[#DFD3C0] dark:bg-[#2C4054]" />
                </div>
              </div>
            )}

            <div className="relative">
              <input
                type={showUnlockPassword ? 'text' : 'password'}
                value={unlockPasswordInput}
                onChange={(e) => {
                  setUnlockPasswordInput(e.target.value);
                  setUnlockError('');
                }}
                placeholder="Password"
                autoFocus
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-[#DFD3C0] dark:border-[#263747] bg-[#FAF6EF] dark:bg-[#16202A] text-sm text-[#1C2B36] dark:text-[#E8EEF3] placeholder-[#8AA0B4] focus:border-apple-yellow dark:focus:border-[#7EAAD0] focus:ring-1 focus:ring-apple-yellow dark:focus:ring-[#7EAAD0] outline-none transition-all shadow-xs"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPassword(!showUnlockPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8AA0B4] hover:text-[#213A50] dark:hover:text-[#E8EEF3] p-1"
              >
                {showUnlockPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {activeNote.passwordHint && (
              <div className="text-[11px] text-[#6E8092] dark:text-[#8AA0B4] text-left px-1">
                <span className="font-semibold">Hint:</span> {activeNote.passwordHint}
              </div>
            )}

            {unlockError && (
              <div className="text-xs text-red-500 font-medium text-left px-1">
                {unlockError}
              </div>
            )}

            <button
              type="submit"
              disabled={isUnlocking}
              className="w-full py-2.5 px-4 rounded-full font-semibold text-sm bg-apple-yellow hover:bg-apple-yellowHover dark:bg-[#345A7D] dark:hover:bg-[#3D6A94] text-white shadow-sm transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {isUnlocking ? 'Unlocking...' : 'Unlock Note'}
            </button>
          </form>
        </div>
      ) : (
        <div
          ref={editorScrollContainerRef}
          className="flex-1 overflow-y-auto px-5 md:px-[51px] py-3 pb-24 md:pb-8 cursor-text select-text"
          onMouseDown={handleContainerMouseDown}
          onMouseMove={handleContainerMouseMove}
          onClickCapture={handleLinkClick}
          onMouseDownCapture={(e) => {
            // Tapping a link doesn't bring up the keyboard
            if (isTouchDevice() && !editor?.isFocused && (e.target as HTMLElement).closest('.note-link')) e.preventDefault();
          }}
          onScroll={() => openedLink && setOpenedLink(null)}
          onClick={(e) => {
            if (isSharedPreview) {
              triggerSaveRequiredNotice();
              return;
            }
            if (editor && !activeNote.isTrash && !isPenMode && !isChecklistFile) {
              // If this was a drag or there is an active text selection, do NOT clear selection!
              if (isMouseSelectingRef.current) {
                isMouseSelectingRef.current = false;
                return;
              }
              const domSel = window.getSelection();
              if (domSel && domSel.toString().length > 0) {
                return;
              }
              if (!editor.state.selection.empty) {
                return;
              }

              const target = e.target as HTMLElement;
              // Ignore if clicked on checkbox, label, input, textarea, select, button, or checklist container
              if (
                target.closest('label') ||
                target.tagName === 'INPUT' ||
                target.tagName === 'TEXTAREA' ||
                target.closest('select') ||
                target.closest('button') ||
                target.closest('[data-checklist-editor="true"]') ||
                target.closest('.tiptap-table-controls') ||
                target.closest('.katex-math-block')
              ) {
                return;
              }
              // If clicked on empty space around or below the text:
              if (!target.closest('.ProseMirror')) {
                const pmDom = editor.view?.dom;
                if (!pmDom) {
                  handleFocusOrCreateLineBelow();
                  return;
                }
                const pmRect = pmDom.getBoundingClientRect();
                if (e.clientY > pmRect.bottom) {
                  // Clicks strictly below the note content -> focus or create clean line below
                  handleFocusOrCreateLineBelow();
                } else if (e.clientY < pmRect.top) {
                  // Clicks above the note content (e.g. date header) -> focus title/start
                  editor.chain().focus('start').run();
                } else {
                  // Clicks in the left or right gutter/padding aligned with a line of text or bullet point
                  const clampedX = Math.max(pmRect.left + 8, Math.min(e.clientX, pmRect.right - 8));
                  const pos = editor.view.posAtCoords({ left: clampedX, top: e.clientY });
                  if (pos && typeof pos.pos === 'number') {
                    const resolved = editor.state.doc.resolve(pos.pos);
                    const selection = Selection.near(resolved);
                    editor.view.dispatch(editor.state.tr.setSelection(selection));
                    editor.commands.focus();
                  } else {
                    handleFocusOrCreateLineBelow();
                  }
                }
              }
            }
          }}
        >
          <div className="max-w-3xl mx-auto">
            {/* Note Date Header: scrolls away with note content */}
            <div className="pt-3 pb-3 flex items-center gap-2.5 min-w-0 text-[13px] text-kyoto-muted dark:text-kyoto-mutedDark select-none pointer-events-none">
              {noteFolder && (
                <span className="h-8 px-3 min-w-0 rounded-full flex items-center gap-1.5 font-semibold bg-[#DCE6EE] dark:bg-[#263A4C] text-apple-yellow dark:text-[#A8CEF0]">
                  <FolderIcon size={14} fill="currentColor" className="shrink-0" />
                  <span className="truncate">{noteFolder.name}</span>
                </span>
              )}
              <span className="shrink-0">{formatEdited(activeNote.updatedAt)}</span>
            </div>

            <div className="relative" style={{ minHeight: containerMinHeight > 0 ? `${containerMinHeight}px` : undefined }}>
              {isChecklistFile ? (
                <ChecklistEditor
                  note={activeNote}
                  onUpdate={(updates) => updateNote(activeNote.id, updates)}
                  isReadOnly={activeNote.isTrash || isSharedPreview}
                  theme={theme}
                  searchTerm={searchQuery}
                  activeMatch={currentMatchIndex}
                />
              ) : (
                <>
                  <EditorContent
                    editor={editor}
                    data-pdf-note-id={activeNote.id}
                    className="prose prose-neutral dark:prose-invert focus:outline-none min-h-[140px] select-text cursor-text"
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onContextMenu={handleContextMenu}
                    onClick={(e) => {
                      if (isPenMode) return;
                      if (isMouseSelectingRef.current) {
                        isMouseSelectingRef.current = false;
                        return;
                      }
                      const domSel = window.getSelection();
                      if (domSel && domSel.toString().length > 0) return;
                      if (editor && !editor.state.selection.empty) return;

                      const target = e.target as HTMLElement;
                      // If click was on a checkbox or its label, do NOT trigger focus or open keyboard
                      if (
                        target.tagName === 'INPUT' ||
                        target.closest('label') ||
                        target.closest('[data-type="taskItem"] > label') ||
                        target.closest('.tiptap-table-controls') ||
                        target.closest('.katex-math-block')
                      ) {
                        return;
                      }
                      const proseMirror = target.closest('.ProseMirror') as HTMLElement | null;
                      if (proseMirror && e.clientY > proseMirror.getBoundingClientRect().bottom) {
                        handleFocusOrCreateLineBelow();
                      } else if (editor && !editor.isFocused && !activeNote.isTrash) {
                        editor.commands.focus();
                      }
                    }}
                  />

                  {/* 5 lines of visual padding (~112px) where clicking brings the cursor up to the line below, and typing preserves this buffer underneath */}
                  <div
                    className="h-28 w-full cursor-text select-none"
                    onClick={handleFocusOrCreateLineBelow}
                    aria-hidden="true"
                  />
                </>
              )}

              {/* Seamless In-Note Drawing Canvas Overlay (Disabled in Checklist mode) */}
              {!isChecklistFile && (
                <InNoteCanvas
                  noteId={activeNote.id}
                  theme={theme}
                  initialStrokesJson={activeNote.drawingStrokes}
                  isPenMode={isPenMode}
                  activeTool={activeDrawingTool}
                  activeColor={currentDrawingColor}
                  activeSize={currentDrawingSize}
                  stylusOnly={stylusOnly}
                  onStylusDetected={handleStylusDetected}
                  onStrokesUpdate={(strokesJson) => {
                    const currentNote = activeNoteRef.current;
                    if (!currentNote) return;

                    const updates: any = {
                      drawingStrokes: strokesJson,
                      isChecklist: false,
                      folderId: currentNote.folderId === 'checklists' ? 'default' : currentNote.folderId,
                    };

                    // If note has no custom title or is 'New Note', and user drew something
                    if ((!currentNote.title || currentNote.title === 'New Note') && strokesJson !== '[]') {
                      updates.title = 'Handwritten Note';
                      updates.plainTextPreview = '[Handwritten Drawing / Annotation]';
                    }

                    updateNote(currentNote.id, updates);
                  }}
                  onHistoryChange={(canUndo, canRedo) => {
                    setCanDrawingUndo(canUndo);
                    setCanDrawingRedo(canRedo);
                  }}
                  undoTrigger={drawingUndoTrigger}
                  redoTrigger={drawingRedoTrigger}
                  clearTrigger={drawingClearTrigger}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Long-Press / Right-Click Floating Action Modal for Images, Tables and Math Formulas */}
      {contextMenu && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[1px] animate-in fade-in duration-150"
          onClick={() => setContextMenu(null)}
        >
          <div
            className="bg-[#FAF6EF] dark:bg-[#1C2733] border border-[#DFD3C0] dark:border-[#263747] rounded-[20px] shadow-2xl p-2.5 min-w-[210px] max-w-[280px] text-xs animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-1 font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px]">
              {contextMenu.type === 'image'
                ? 'Image Options'
                : contextMenu.type === 'table'
                  ? 'Table Options'
                  : 'Formula Options'}
            </div>

            {contextMenu.type === 'image' ? (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (contextMenu.targetEl) {
                      const img = (contextMenu.targetEl.tagName === 'IMG'
                        ? contextMenu.targetEl
                        : contextMenu.targetEl.querySelector('img')) as HTMLImageElement;
                      if (img) {
                        setMarkupTarget({
                          el: img,
                          src: img.src,
                          strokes: img.getAttribute('data-strokes'),
                        });
                      }
                    }
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-[#213A50] dark:text-[#E8EEF3] hover:bg-[#EBE2D3] dark:hover:bg-[#263747] font-medium transition-colors"
                >
                  <Edit3 size={14} className="text-[#395060] dark:text-[#7EAAD0]" />
                  <span>Annotate & Markup</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (editor && contextMenu.targetEl) {
                      try {
                        const pos = editor.view.posAtDOM(contextMenu.targetEl, 0);
                        if (typeof pos === 'number' && pos >= 0) {
                          editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run();
                        } else {
                          contextMenu.targetEl.remove();
                        }
                      } catch (_) {
                        contextMenu.targetEl.remove();
                      }
                    }
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-medium transition-colors"
                >
                  <Trash2 size={14} />
                  <span>Delete Image</span>
                </button>
              </div>
            ) : contextMenu.type === 'table' ? (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    editor?.chain().focus().deleteTable().run();
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-medium transition-colors"
                >
                  <Trash2 size={14} />
                  <span>Delete Table</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    editor?.chain().focus().addRowAfter().run();
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-[#213A50] dark:text-[#E8EEF3] hover:bg-[#EBE2D3] dark:hover:bg-[#263747] transition-colors"
                >
                  <Plus size={14} />
                  <span>Add Row Below</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    editor?.chain().focus().addColumnAfter().run();
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-[#213A50] dark:text-[#E8EEF3] hover:bg-[#EBE2D3] dark:hover:bg-[#263747] transition-colors"
                >
                  <Plus size={14} />
                  <span>Add Column Right</span>
                </button>
              </div>
            ) : (
              <div className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (editor && contextMenu.targetEl) {
                      let deleted = false;
                      try {
                        const target = contextMenu.targetEl;
                        editor.state.doc.descendants((node, pos) => {
                          if (deleted) return false;
                          if (node.type.name === 'mathBlock') {
                            const dom = editor.view.nodeDOM(pos);
                            if (
                              dom === target ||
                              (dom && (dom as HTMLElement).contains(target)) ||
                              target.contains(dom as Node)
                            ) {
                              editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
                              deleted = true;
                              return false;
                            }
                          }
                          return true;
                        });
                      } catch (_) { }

                      if (!deleted) {
                        try {
                          const pos = editor.view.posAtDOM(contextMenu.targetEl, 0);
                          if (typeof pos === 'number' && pos >= 0) {
                            const node = editor.state.doc.nodeAt(pos);
                            const size = node ? node.nodeSize : 1;
                            editor.chain().focus().deleteRange({ from: pos, to: pos + size }).run();
                            deleted = true;
                          }
                        } catch (_) { }
                      }

                      if (!deleted) {
                        contextMenu.targetEl.remove();
                      }
                    }
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 font-medium transition-colors"
                >
                  <Trash2 size={14} />
                  <span>Delete Formula</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (contextMenu.targetEl) {
                      contextMenu.targetEl.click();
                    }
                    setContextMenu(null);
                  }}
                  className="w-full flex items-center space-x-2 px-3 py-2 rounded-lg text-[#213A50] dark:text-[#E8EEF3] hover:bg-[#EBE2D3] dark:hover:bg-[#263747] transition-colors"
                >
                  <Edit3 size={14} />
                  <span>Edit Formula</span>
                </button>
              </div>
            )}

            <div className="h-px bg-[#DFD3C0] dark:bg-[#263747] my-1.5" />
            <button
              type="button"
              onClick={() => setContextMenu(null)}
              className="w-full text-center px-3 py-1.5 rounded-lg text-[#6E8092] dark:text-[#8AA0B4] hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {openedLink && editor && (
        <LinkMenu
          link={openedLink}
          onClose={() => setOpenedLink(null)}
          onEdit={() => {
            editor.commands.setTextSelection(openedLink.pos! + 1);
            editLinkRef.current();
          }}
          onRemove={() => {
            editor.chain().setTextSelection(openedLink.pos! + 1).unsetLink().run();
            setOpenedLink(null);
          }}
        />
      )}
      {linkToEdit && editor && (
        <LinkModal
          href={linkToEdit.href}
          text={linkToEdit.text}
          onClose={() => setLinkToEdit(null)}
          onSave={(href, text) => {
            const { from, to, text: before } = linkToEdit;
            setLinkToEdit(null);
            // The note may have changed on another device meanwhile
            if (to > editor.state.doc.content.size || editor.state.doc.textBetween(from, to) !== before) return;
            const chain = editor.chain().focus();
            if (text === before) chain.setTextSelection({ from, to }).setLink({ href }).setTextSelection(to).run();
            else {
              const marks = editor.state.doc.resolve(from === to ? from : from + 1).marks().filter((m) => m.type.name !== 'link');
              chain
                .insertContentAt({ from, to }, { type: 'text', text, marks: [...marks.map((m) => m.toJSON()), { type: 'link', attrs: { href } }] })
                .run();
            }
          }}
        />
      )}

      {createPortal(
        <ConfirmDeleteModal
          isOpen={showClearDrawingsConfirm}
          onClose={() => setShowClearDrawingsConfirm(false)}
          onConfirm={() => {
            setShowClearDrawingsConfirm(false);
            setDrawingClearTrigger((c) => c + 1);
          }}
          title="Clear all drawings?"
          message="This removes every drawing in this note. Your typed text stays."
          confirmLabel="Clear All"
        />,
        document.body
      )}

      {/* Interactive Image Markup Modal */}
      {markupTarget && (
        <ImageMarkupModal
          isOpen={Boolean(markupTarget)}
          imageSrc={markupTarget.src}
          initialStrokesJson={markupTarget.strokes}
          onClose={() => setMarkupTarget(null)}
          onSave={handleSaveMarkup}
        />
      )}
    </div>
  );
};

