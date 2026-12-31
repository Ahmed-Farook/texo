import React, { useCallback, useRef, useState } from 'react';
import { ToolbarActions, type ToolbarAction } from './ToolbarActions';
import { ToolbarPopover } from './ToolbarPopover';
import { Editor } from '@tiptap/react';
import { HighlighterIcon, PenIcon } from '../Drawing/DrawingIcons';
import {
  Keyboard,
  Eraser,
  Lasso,
  Hand,
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Highlighter as TextHighlightIcon,
  Link as LinkIcon,
  CheckSquare,
  List,
  ListOrdered,
  Quote,
  Code,
  Minus,
  Columns2,
  Rows2,
  Undo2,
  Redo2,
  Heading1,
  Heading2,
  Heading3,
  Trash2,
  Table as TableIcon,
  ImagePlus,
} from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { toggleUnifiedCodeBlock } from '../../utils/editorCommands';
import { compressImageFile } from '../../utils/imageCompressor';
import type { DrawingToolType } from '../Drawing/InNoteCanvas';

const PRESET_COLORS = [
  { name: 'Kyoto Indigo', value: '#213A50' },
  { name: 'Charcoal', value: '#1C2B36' },
  { name: 'Pure White', value: '#FFFFFF' },
  { name: 'Vermilion Red', value: '#DC2626' },
  { name: 'Amber Gold', value: '#D97706' },
  { name: 'Emerald Green', value: '#059669' },
  { name: 'Cobalt Blue', value: '#2563EB' },
  { name: 'Purple Orchid', value: '#7C3AED' },
  { name: 'Neon Yellow', value: '#FACC15' },
  { name: 'Blush Pink', value: '#F472B6' },
];

const STROKE_SIZES = [
  { label: 'Fine', value: 2.5 },
  { label: 'Medium', value: 5 },
  { label: 'Bold', value: 9 },
  { label: 'Broad', value: 16 },
];

const ERASER_SIZES = [
  { label: 'Fine', value: 4 },
  { label: 'Medium', value: 8 },
  { label: 'Large', value: 14 },
  { label: 'Broad', value: 24 },
];

export type DrawingTool = DrawingToolType;

interface EditorToolbarProps {
  editor: Editor | null;
  isVisible: boolean;
  onEditLink: () => void;
  // Samsung Notes Seamless In-Note Drawing State
  isPenMode: boolean;
  onTogglePenMode: (penMode: boolean) => void;
  activeDrawingTool: DrawingTool;
  onChangeDrawingTool: (tool: DrawingTool) => void;
  penColor: string;
  onChangePenColor: (color: string) => void;
  penSize: number;
  onChangePenSize: (size: number) => void;
  highlighterColor: string;
  onChangeHighlighterColor: (color: string) => void;
  highlighterSize: number;
  onChangeHighlighterSize: (size: number) => void;
  eraserSize: number;
  onChangeEraserSize: (size: number) => void;
  stylusOnly: boolean;
  onToggleStylusOnly: () => void;
  canDrawingUndo: boolean;
  canDrawingRedo: boolean;
  onDrawingUndo: () => void;
  onDrawingRedo: () => void;
  hasDrawings: boolean;
  onDrawingClear: () => void;
}

export const EditorToolbar: React.FC<EditorToolbarProps> = ({
  editor,
  isVisible,
  onEditLink,
  isPenMode,
  onTogglePenMode,
  activeDrawingTool,
  onChangeDrawingTool,
  penColor,
  onChangePenColor,
  penSize,
  onChangePenSize,
  highlighterColor,
  onChangeHighlighterColor,
  highlighterSize,
  onChangeHighlighterSize,
  eraserSize,
  onChangeEraserSize,
  stylusOnly,
  onToggleStylusOnly,
  canDrawingUndo,
  canDrawingRedo,
  onDrawingUndo,
  onDrawingRedo,
  hasDrawings,
  onDrawingClear,
}) => {
  const [options, setOptions] = useState<{ tool: 'pen' | 'eraser'; anchor: HTMLButtonElement } | null>(null);
  const closeOptions = useCallback(() => setOptions(null), []);
  const imageInputRef = useRef<HTMLInputElement>(null);

  if (!editor || !isVisible) return null;

  // A newly opened note can have its caret in the required H1. Blocks belong below it.
  const focusBody = () => {
    const { doc, selection } = editor.state;
    const chain = editor.chain().focus();
    if (selection.$from.index(0) === 0 && doc.firstChild?.type.name === 'heading') {
      const afterTitle = doc.firstChild.nodeSize;
      const next = doc.maybeChild(1);
      if (next?.type.name !== 'paragraph' || next.content.size) {
        chain.insertContentAt(afterTitle, { type: 'paragraph' });
      }
      chain.setTextSelection(afterTitle + 1);
    }
    return chain;
  };

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    triggerHaptic();
    try {
      // Downscale to max 1200px and compress to WebP/JPEG (0.82) to keep storage footprint minimal (<100KB)
      const compressed = await compressImageFile(file, 1200, 0.82);
      if (compressed) {
        focusBody().setImage({ src: compressed }).run();
      }
    } catch (err) {
      console.warn('Failed to compress uploaded image:', err);
    }
    e.target.value = '';
  };

  const isEraserActive =
    activeDrawingTool === 'partial_eraser' ||
    activeDrawingTool === 'stroke_eraser' ||
    activeDrawingTool === 'eraser';

  const isPenActive = activeDrawingTool === 'pen' || activeDrawingTool === 'highlighter';

  const currentToolColor = activeDrawingTool === 'highlighter' ? highlighterColor : penColor;
  const currentToolSize =
    activeDrawingTool === 'highlighter'
      ? highlighterSize
      : activeDrawingTool === 'pen'
      ? penSize
      : eraserSize;

  const inTable = editor.isActive('table');
  const inLink = editor.isActive('link');
  const history: ToolbarAction[] = [
    {
      label: 'Undo', icon: <Undo2 size={15} />, priority: 10,
      disabled: isPenMode ? !canDrawingUndo : !editor.can().undo(),
      run: () => {
        triggerHaptic();
        if (isPenMode) onDrawingUndo();
        else editor.chain().focus().undo().run();
      },
    },
    {
      label: 'Redo', icon: <Redo2 size={15} />, priority: 9,
      disabled: isPenMode ? !canDrawingRedo : !editor.can().redo(),
      run: () => {
        triggerHaptic();
        if (isPenMode) onDrawingRedo();
        else editor.chain().focus().redo().run();
      },
    },
  ];

  const penLabel = activeDrawingTool === 'highlighter' ? 'Highlighter' : 'Pen';
  const eraserLabel = activeDrawingTool === 'stroke_eraser' ? 'Stroke Eraser' : 'Eraser';
  const tools: ToolbarAction[][] = isPenMode ? [
    [
      {
        label: penLabel, inlineLabel: penLabel, active: isPenActive, priority: 10,
        title: 'Pen (Click to select, click again for color & thickness)',
        icon: (
          <>
            {activeDrawingTool === 'highlighter' ? <HighlighterIcon size={18} /> : <PenIcon size={18} />}
            <span className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/40" style={{ backgroundColor: currentToolColor }} />
          </>
        ),
        run: anchor => {
          triggerHaptic();
          if (isPenActive) setOptions(options?.tool === 'pen' ? null : { tool: 'pen', anchor });
          else onChangeDrawingTool('pen');
        },
      },
      {
        label: eraserLabel, inlineLabel: eraserLabel, active: isEraserActive, priority: 9,
        title: 'Eraser (Click to select, click again for Area vs Stroke & size)',
        icon: <Eraser size={15} />,
        run: anchor => {
          triggerHaptic();
          if (isEraserActive) setOptions(options?.tool === 'eraser' ? null : { tool: 'eraser', anchor });
          else onChangeDrawingTool('partial_eraser');
        },
      },
      {
        label: 'Lasso Select', inlineLabel: 'Select', active: activeDrawingTool === 'lasso',
        title: 'Lasso Select (Move, Resize, or Delete Portion of Drawing)',
        icon: <Lasso size={15} />,
        run: () => {
          triggerHaptic();
          onChangeDrawingTool('lasso');
        },
      },
      {
        label: 'Stylus Only', inlineLabel: 'Stylus Only', active: stylusOnly,
        title: stylusOnly ? 'Stylus-Only Mode ON (Hand drawing blocked)' : 'Finger Drawing ON (Tap to lock to S-Pen / Apple Pencil only)',
        icon: <Hand size={15} />,
        run: () => {
          triggerHaptic();
          onToggleStylusOnly();
        },
      },
    ],
    [{
      label: 'Clear All Drawings', inlineLabel: 'Clear All', icon: <Trash2 size={15} />,
      danger: true, disabled: !hasDrawings,
      run: () => {
        triggerHaptic();
        onDrawingClear();
      },
    }],
  ] : [
    [
      {
        label: 'Title (H1)', icon: <Heading1 size={15} />, active: editor.isActive('heading', { level: 1 }),
        run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        label: 'Heading (H2)', icon: <Heading2 size={15} />, active: editor.isActive('heading', { level: 2 }),
        run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        label: 'Subheading (H3)', icon: <Heading3 size={15} />, active: editor.isActive('heading', { level: 3 }),
        run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
      },
    ],
    [
      {
        label: 'Bold', icon: <Bold size={15} />, active: editor.isActive('bold'), priority: 7,
        run: () => editor.chain().focus().toggleBold().run(),
      },
      {
        label: 'Italic', icon: <Italic size={15} />, active: editor.isActive('italic'), priority: 6,
        run: () => editor.chain().focus().toggleItalic().run(),
      },
      {
        label: 'Underline', icon: <UnderlineIcon size={15} />, active: editor.isActive('underline'), priority: 5,
        run: () => editor.chain().focus().toggleUnderline().run(),
      },
      {
        label: 'Strikethrough', icon: <Strikethrough size={15} />, active: editor.isActive('strike'),
        run: () => editor.chain().focus().toggleStrike().run(),
      },
      {
        label: 'Highlight Text', icon: <TextHighlightIcon size={15} />, active: editor.isActive('highlight'), priority: 3,
        run: () => editor.chain().focus().toggleHighlight().run(),
      },
      {
        label: inLink ? 'Edit Link' : 'Add Link', icon: <LinkIcon size={15} />, active: inLink,
        run: onEditLink,
      },
    ],
    [
      {
        label: 'Checklist', icon: <CheckSquare size={15} />, active: editor.isActive('taskList'), priority: 6,
        run: () => focusBody().toggleTaskList().run(),
      },
      {
        label: 'Bullet List', icon: <List size={15} />, active: editor.isActive('bulletList'), priority: 4,
        run: () => focusBody().toggleBulletList().run(),
      },
      {
        label: 'Numbered List', icon: <ListOrdered size={15} />, active: editor.isActive('orderedList'), priority: 3,
        run: () => focusBody().toggleOrderedList().run(),
      },
    ],
    [
      {
        label: 'Blockquote', icon: <Quote size={15} />, active: editor.isActive('blockquote'),
        run: () => focusBody().toggleBlockquote().run(),
      },
      {
        label: 'Code Block', icon: <Code size={15} />, active: editor.isActive('codeBlock'),
        run: () => {
          focusBody().run();
          toggleUnifiedCodeBlock(editor);
        },
      },
      {
        label: 'Horizontal Divider', icon: <Minus size={15} />,
        run: () => focusBody().setHorizontalRule().run(),
      },
    ],
    [
      {
        label: 'Add Photo / Image', inlineLabel: 'Photo', icon: <ImagePlus size={15} />,
        run: () => {
          triggerHaptic();
          imageInputRef.current?.click();
        },
      },
      {
        label: inTable ? 'Delete Table' : 'Insert Table (3x3)', inlineLabel: 'Table',
        icon: <TableIcon size={15} />, danger: inTable,
        run: () => {
          triggerHaptic();
          if (inTable) editor.chain().focus().deleteTable().run();
          else focusBody().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        },
      },
    ],
  ];

  if (!isPenMode && inTable) {
    tools.push([
      {
        label: 'Add Row Below', icon: <><Rows2 size={15} />+</>, priority: 8,
        run: () => editor.chain().focus().addRowAfter().run(),
      },
      {
        label: 'Delete Row', icon: <><Rows2 size={15} />−</>, danger: true, priority: 4,
        run: () => editor.chain().focus().deleteRow().run(),
      },
      {
        label: 'Add Column Right', icon: <><Columns2 size={15} />+</>, priority: 8,
        run: () => editor.chain().focus().addColumnAfter().run(),
      },
      {
        label: 'Delete Column', icon: <><Columns2 size={15} />−</>, danger: true, priority: 4,
        run: () => editor.chain().focus().deleteColumn().run(),
      },
    ]);
  }

  return (
    <div
      role="group"
      aria-label="Editor tools"
      data-mode={isPenMode ? 'draw' : 'type'}
      className="editor-toolbar h-11 md:h-10 flex items-center gap-1 px-2.5 border-t md:border-t-0 md:border-b border-apple-border dark:border-apple-borderDark bg-[#F2ECE0] dark:bg-[#151E28] md:sticky md:top-0 z-30 select-none text-xs shrink-0 order-last md:order-first"
    >
      <div className="flex items-center bg-[#E5DCCB]/90 dark:bg-[#1A2530] border border-[#DFD3C0] dark:border-[#263747] rounded-lg p-0.5 shrink-0">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            triggerHaptic();
            closeOptions();
            onTogglePenMode(false);
          }}
          aria-label="Type"
          aria-pressed={!isPenMode}
          title="Type (Keyboard Text Mode)"
          className={`flex items-center space-x-1 px-2 py-1 rounded text-xs font-semibold transition-colors duration-75 outline-none ${
            !isPenMode
              ? 'bg-[#FAF6EF] dark:bg-[#25394C] text-[#213A50] dark:text-[#E8EEF3]'
              : 'text-[#5A6D7E] dark:text-[#8AA0B4] hover:text-[#213A50] dark:hover:text-white'
          }`}
        >
          <Keyboard size={13} />
          <span className="toolbar-label">Type</span>
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            triggerHaptic();
            onTogglePenMode(true);
          }}
          aria-label="Draw"
          aria-pressed={isPenMode}
          title="Draw (Samsung Notes Stylus & Pen Mode)"
          className={`flex items-center space-x-1 px-2 py-1 rounded text-xs font-semibold transition-colors duration-75 outline-none ${
            isPenMode
              ? 'bg-apple-yellow dark:bg-[#2C4A68] text-white'
              : 'text-[#5A6D7E] dark:text-[#8AA0B4] hover:text-[#213A50] dark:hover:text-white'
          }`}
        >
          <PenIcon size={16} />
          <span className="toolbar-label">Draw</span>
        </button>
      </div>

      <div className="h-3.5 w-px bg-[#DFD3C0] dark:bg-[#223344] shrink-0 mx-0.5" />

      <input type="file" ref={imageInputRef} accept="image/*" className="hidden" onChange={handleImageFileChange} />
      <ToolbarActions groups={[history, ...tools]} />

      {isPenMode && options?.tool === 'pen' && (
        <ToolbarPopover anchor={options.anchor} onClose={closeOptions}>
          <div className="font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px] mb-2">
            Drawing Tool
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-[#EFE8DA] dark:bg-[#151E28] rounded-lg mb-3">
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onChangeDrawingTool('pen');
              }}
              className={`px-2 py-1.5 rounded-md font-medium text-xs transition-colors duration-75 flex items-center justify-center space-x-1.5 outline-none focus:outline-none ${
                activeDrawingTool === 'pen'
                  ? 'bg-white dark:bg-[#2C4A68] text-[#213A50] dark:text-white shadow-xs font-semibold'
                  : 'text-[#6E8092] dark:text-[#8AA0B4]'
              }`}
            >
              <PenIcon size={16} />
              <span>Pen</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onChangeDrawingTool('highlighter');
              }}
              className={`px-2 py-1.5 rounded-md font-medium text-xs transition-colors duration-75 flex items-center justify-center space-x-1.5 outline-none focus:outline-none ${
                activeDrawingTool === 'highlighter'
                  ? 'bg-white dark:bg-[#2C4A68] text-[#213A50] dark:text-white shadow-xs font-semibold'
                  : 'text-[#6E8092] dark:text-[#8AA0B4]'
              }`}
            >
              <HighlighterIcon size={16} />
              <span>Highlighter</span>
            </button>
          </div>

          <div className="font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px] mb-1.5">
            Ink Color
          </div>
          <div className="grid grid-cols-5 gap-2 mb-3">
            {PRESET_COLORS.map((c) => {
              const isSelected = currentToolColor.toLowerCase() === c.value.toLowerCase();
              const isLight = c.value === '#FFFFFF' || c.value === '#FACC15' || c.value === '#F472B6';
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (activeDrawingTool === 'highlighter') {
                      onChangeHighlighterColor(c.value);
                    } else {
                      onChangePenColor(c.value);
                    }
                  }}
                  title={c.name}
                  className={`w-7 h-7 rounded-full flex items-center justify-center relative select-none border border-black/20 dark:border-white/30 outline-none focus:outline-none transition-transform duration-75 ${
                    isSelected
                      ? 'ring-2 ring-[#213A50] dark:ring-white ring-offset-2 ring-offset-[#FAF6EF] dark:ring-offset-[#1C2733] scale-110 shadow-md'
                      : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.value }}
                >
                  {isSelected && (
                    <div
                      className={`w-2.5 h-2.5 rounded-full ring-1 ring-black/20 dark:ring-white/40 shadow-xs ${
                        isLight ? 'bg-[#1C2B36]' : 'bg-white'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px] mb-1.5">
            Thickness
          </div>
          <div className="flex items-center justify-between gap-1">
            {STROKE_SIZES.map((sz) => {
              const isSelected = Math.abs(currentToolSize - sz.value) < 0.8;
              return (
                <button
                  key={sz.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    if (activeDrawingTool === 'highlighter') {
                      onChangeHighlighterSize(sz.value);
                    } else {
                      onChangePenSize(sz.value);
                    }
                  }}
                  className={`flex-1 flex flex-col items-center py-1.5 px-1 rounded-md text-[10px] outline-none focus:outline-none transition-colors duration-75 ${
                    isSelected
                      ? 'border-2 border-[#213A50] dark:border-[#7EAAD0] bg-[#FAF6EF] dark:bg-[#203448] font-bold text-[#213A50] dark:text-[#E8EEF3] shadow-xs'
                      : 'border border-[#DFD3C0] dark:border-[#263747] text-[#6E8092] dark:text-[#8AA0B4] hover:bg-[#EBE2D3] dark:hover:bg-[#1E2D3B]'
                  }`}
                >
                  <div
                    className="rounded-full bg-current mb-1"
                    style={{
                      width: `${Math.min(14, sz.value + 2)}px`,
                      height: `${Math.min(14, sz.value + 2)}px`,
                    }}
                  />
                  <span>{sz.label}</span>
                </button>
              );
            })}
          </div>
        </ToolbarPopover>
      )}

      {isPenMode && options?.tool === 'eraser' && (
        <ToolbarPopover anchor={options.anchor} onClose={closeOptions}>
          <div className="font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px] mb-2">
            Eraser Type
          </div>
          <div className="grid grid-cols-2 gap-1.5 p-0.5 bg-[#EFE8DA] dark:bg-[#151E28] rounded-lg mb-3">
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onChangeDrawingTool('partial_eraser');
              }}
              className={`px-2 py-1.5 rounded-md font-medium text-xs transition-colors duration-75 outline-none focus:outline-none ${
                activeDrawingTool === 'partial_eraser' || activeDrawingTool === 'eraser'
                  ? 'bg-white dark:bg-[#2C4A68] text-[#213A50] dark:text-white shadow-xs font-semibold'
                  : 'text-[#6E8092] dark:text-[#8AA0B4]'
              }`}
            >
              Area Eraser
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic();
                onChangeDrawingTool('stroke_eraser');
              }}
              className={`px-2 py-1.5 rounded-md font-medium text-xs transition-colors duration-75 outline-none focus:outline-none ${
                activeDrawingTool === 'stroke_eraser'
                  ? 'bg-white dark:bg-[#2C4A68] text-[#213A50] dark:text-white shadow-xs font-semibold'
                  : 'text-[#6E8092] dark:text-[#8AA0B4]'
              }`}
            >
              Stroke Eraser
            </button>
          </div>

          <div className="font-semibold text-[#5A6E82] dark:text-[#8AA0B4] uppercase tracking-wider text-[10px] mb-1.5">
            Eraser Size
          </div>
          <div className="flex items-center justify-between gap-1 mb-3">
            {ERASER_SIZES.map((sz) => {
              const isSelected = Math.abs(eraserSize - sz.value) < 0.8;
              return (
                <button
                  key={sz.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    onChangeEraserSize(sz.value);
                  }}
                  className={`flex-1 flex flex-col items-center py-1.5 px-1 rounded-md text-[10px] outline-none focus:outline-none transition-colors duration-75 ${
                    isSelected
                      ? 'border-2 border-[#213A50] dark:border-[#7EAAD0] bg-[#FAF6EF] dark:bg-[#203448] font-bold text-[#213A50] dark:text-[#E8EEF3] shadow-xs'
                      : 'border border-[#DFD3C0] dark:border-[#263747] text-[#6E8092] dark:text-[#8AA0B4] hover:bg-[#EBE2D3] dark:hover:bg-[#1E2D3B]'
                  }`}
                >
                  <div
                    className="rounded-full bg-current mb-1"
                    style={{
                      width: `${Math.min(14, sz.value + 4)}px`,
                      height: `${Math.min(14, sz.value + 4)}px`,
                    }}
                  />
                  <span>{sz.label}</span>
                </button>
              );
            })}
          </div>

          <div className="h-px bg-[#DFD3C0] dark:bg-[#263747] my-2" />

          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              onDrawingClear();
              closeOptions();
            }}
            disabled={!hasDrawings}
            className="w-full flex items-center justify-center space-x-1.5 py-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 disabled:pointer-events-none font-medium transition-colors"
          >
            <Trash2 size={13} />
            <span>Clear All Drawings</span>
          </button>
        </ToolbarPopover>
      )}
    </div>
  );
};
