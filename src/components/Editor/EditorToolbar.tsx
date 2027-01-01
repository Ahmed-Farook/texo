import React, { useRef, useState, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Editor } from '@tiptap/react';
import { HighlighterIcon, PenIcon } from '../Drawing/DrawingIcons';
import {
  Keyboard,
  PencilLine,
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
  Undo2,
  Redo2,
  Heading1,
  Heading2,
  Heading3,
  Trash2,
  Table as TableIcon,
  ImagePlus,
  MoreHorizontal,
} from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { toggleUnifiedCodeBlock } from '../../utils/editorCommands';
import { compressImageFile } from '../../utils/imageCompressor';
import { useIsDesktop } from '../../utils/screen';
import { useCloseOnBack } from '../../utils/backButton';
import { ToolbarMenu } from './ToolbarMenu';
import { Placement, placeNear } from './toolbarPlacement';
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

/** A button of the bar. Those that don't fit move to the More tools menu. */
export interface ToolbarTool {
  id: string;
  title: string;
  /** What the menu calls it */
  label: string;
  icon?: React.ReactNode;
  /** Shown in the bar instead of an icon */
  text?: string;
  group: number;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
}

/** What stays in the bar the longest as it gets narrower, most important first */
const KEEP_ORDER = [
  'undo', 'redo', 'addRow', 'addColumn', 'deleteRow', 'deleteColumn', 'deleteTable',
  'bold', 'checklist', 'bullets', 'photo', 'link', 'italic', 'h1', 'h2', 'insertTable', 'underline',
  'numbers', 'h3', 'highlight', 'strike', 'quote', 'code', 'divider',
  'lasso', 'clear', 'stylus',
];
/** Phones show these first, before the ones you swipe to */
const PHONE_FIRST = ['bold', 'checklist', 'bullets', 'photo'];
const GAP = 2;
const DIVIDER_WIDTH = 5;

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
  const [showPenPopover, setShowPenPopover] = useState(false);
  const [showEraserPopover, setShowEraserPopover] = useState(false);
  const penButtonRef = useRef<HTMLButtonElement>(null);
  const eraserButtonRef = useRef<HTMLButtonElement>(null);
  const penPopoverRef = useRef<HTMLDivElement>(null);
  const eraserPopoverRef = useRef<HTMLDivElement>(null);
  const [penPos, setPenPos] = useState<Placement | null>(null);
  const [eraserPos, setEraserPos] = useState<Placement | null>(null);
  const toolbarScrollRef = useRef<HTMLDivElement>(null);
  const prevIsTableRef = useRef(false);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // The bar's own room, and the tools that didn't fit in it
  const wrapperRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const [space, setSpace] = useState(0);
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const closeMore = useCallback(() => setIsMoreOpen(false), []);
  const isDesktop = useIsDesktop();
  // Fingers swipe the phone's bar; a mouse can't
  const canSwipe = !isDesktop && window.matchMedia('(pointer: coarse)').matches;
  const isShown = Boolean(editor && isVisible);
  const isInTable = !isPenMode && Boolean(editor?.isActive('table'));

  const updatePenPosition = () => {
    if (penButtonRef.current) setPenPos(placeNear(penButtonRef.current, 288, 270));
  };

  const updateEraserPosition = () => {
    if (eraserButtonRef.current) setEraserPos(placeNear(eraserButtonRef.current, 256, 230));
  };

  const closePopovers = () => {
    setShowPenPopover(false);
    setShowEraserPopover(false);
  };
  useCloseOnBack(showPenPopover || showEraserPopover, closePopovers);

  const togglePenPopover = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    triggerHaptic();
    setShowEraserPopover(false);
    if (!isPenActive) {
      onChangeDrawingTool('pen');
      setShowPenPopover(false);
      return;
    }
    if (showPenPopover) {
      setShowPenPopover(false);
    } else {
      updatePenPosition();
      setShowPenPopover(true);
    }
  };

  const toggleEraserPopover = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    triggerHaptic();
    setShowPenPopover(false);
    if (!isEraserActive) {
      onChangeDrawingTool('partial_eraser');
      setShowEraserPopover(false);
      return;
    }
    if (showEraserPopover) {
      setShowEraserPopover(false);
    } else {
      updateEraserPosition();
      setShowEraserPopover(true);
    }
  };

  // Close floating popovers when clicking outside or scrolling
  useEffect(() => {
    if (!showPenPopover && !showEraserPopover) return;

    const handleClickOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        showPenPopover &&
        penPopoverRef.current &&
        !penPopoverRef.current.contains(target) &&
        !penButtonRef.current?.contains(target)
      ) {
        setShowPenPopover(false);
      }
      if (
        showEraserPopover &&
        eraserPopoverRef.current &&
        !eraserPopoverRef.current.contains(target) &&
        !eraserButtonRef.current?.contains(target)
      ) {
        setShowEraserPopover(false);
      }
    };

    const handleScrollOrResize = (e: Event) => {
      const target = e.target as Node;
      if (
        (penPopoverRef.current && penPopoverRef.current.contains(target)) ||
        (eraserPopoverRef.current && eraserPopoverRef.current.contains(target))
      ) {
        return;
      }
      setShowPenPopover(false);
      setShowEraserPopover(false);
    };

    // Escape closes the options, not the note under them
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setShowPenPopover(false);
      setShowEraserPopover(false);
    };

    window.addEventListener('keydown', handleEscape, true);
    document.addEventListener('mousedown', handleClickOutside, true);
    document.addEventListener('touchstart', handleClickOutside, true);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      window.removeEventListener('keydown', handleEscape, true);
      document.removeEventListener('mousedown', handleClickOutside, true);
      document.removeEventListener('touchstart', handleClickOutside, true);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [showPenPopover, showEraserPopover]);

  // On a phone, swipe to the table's own tools when the cursor enters a table
  useEffect(() => {
    if (isInTable && !prevIsTableRef.current && canSwipe) {
      toolbarScrollRef.current?.scrollTo({ left: toolbarScrollRef.current.scrollWidth, behavior: 'smooth' });
    }
    prevIsTableRef.current = isInTable;
  }, [isInTable, canSwipe]);

  // The editor around the bar decides how much room there is, so the sidebar and the notes list count too
  useLayoutEffect(() => {
    const bar = toolbarScrollRef.current;
    const pane = wrapperRef.current?.parentElement;
    if (!isShown || !bar || !pane) return;
    const measure = () => setSpace(isDesktop ? pane.clientWidth - 24 - 12 : bar.clientWidth - 24);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [isShown, isDesktop]);

  const showLabels = isDesktop ? space >= 620 : window.innerWidth >= 640 && canSwipe;

  // Tools that don't fit stay in the page, invisible, so their widths are always known
  useLayoutEffect(() => {
    const bar = toolbarScrollRef.current;
    if (!isShown || !bar || !space) return;
    let hidden: string[] = [];
    if (!canSwipe) {
      const width = (el: Element) => (el as HTMLElement).offsetWidth;
      const fixed = [...bar.querySelectorAll('[data-fixed]')].map(width).filter(Boolean);
      const all = [...bar.querySelectorAll<HTMLElement>('[data-tool]')].map((el) => ({
        id: el.dataset.tool!,
        group: el.dataset.group!,
        width: width(el),
      }));
      const more = moreButtonRef.current ? width(moreButtonRef.current) : 0;
      const needed = (shown: typeof all, withMore: boolean) => {
        const parts = [...fixed, ...shown.map((t) => t.width), ...(withMore ? [more] : [])];
        const dividers = isDesktop ? new Set(shown.map((t) => t.group)).size + 1 : 0;
        return parts.reduce((sum, w) => sum + w + GAP, 0) + dividers * (DIVIDER_WIDTH + GAP);
      };
      let shown = all;
      const leaving = [...all].sort((a, b) => KEEP_ORDER.indexOf(b.id) - KEEP_ORDER.indexOf(a.id));
      while (shown.length && needed(shown, shown !== all) > space) {
        const next = leaving.shift()!;
        shown = shown.filter((t) => t !== next);
      }
      hidden = all.filter((t) => !shown.includes(t)).map((t) => t.id);
    }
    setHiddenIds((prev) => (prev.join() === hidden.join() ? prev : hidden));
    if (!hidden.length) setIsMoreOpen(false);
  }, [isShown, space, isDesktop, canSwipe, showLabels, isPenMode, isInTable, activeDrawingTool]);

  if (!editor || !isVisible) return null;

  const handleImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    triggerHaptic();
    try {
      // Downscale to max 1200px and compress to WebP/JPEG (0.82) to keep storage footprint minimal (<100KB)
      const compressed = await compressImageFile(file, 1200, 0.82);
      if (compressed) {
        editor.chain().focus().setImage({ src: compressed }).run();
      }
    } catch (err) {
      console.warn('Failed to compress uploaded image:', err);
    }
    e.target.value = '';
  };

  const getBtnClass = (isActive: boolean) =>
    `p-1.5 rounded-full shrink-0 transition-colors outline-none focus:outline-none focus-visible:outline-none ${
      isActive
        ? 'bg-kyoto-card dark:bg-[#3A4D60] text-[#213A50] dark:text-[#A8CEF0] font-bold'
        : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60] hover:text-[#213A50] dark:hover:text-[#E8EEF3]'
    }`;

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

  const setPenMode = (on: boolean) => {
    triggerHaptic();
    setShowPenPopover(false);
    setShowEraserPopover(false);
    setIsMoreOpen(false);
    onTogglePenMode(on);
  };

  const chain = () => editor.chain().focus();
  const typeTools: ToolbarTool[] = [
    { id: 'h1', group: 1, title: 'Title (H1)', label: 'Title', icon: <Heading1 size={15} />, active: editor.isActive('heading', { level: 1 }), run: () => chain().toggleHeading({ level: 1 }).run() },
    { id: 'h2', group: 1, title: 'Heading (H2)', label: 'Heading', icon: <Heading2 size={15} />, active: editor.isActive('heading', { level: 2 }), run: () => chain().toggleHeading({ level: 2 }).run() },
    { id: 'h3', group: 1, title: 'Subheading (H3)', label: 'Subheading', icon: <Heading3 size={15} />, active: editor.isActive('heading', { level: 3 }), run: () => chain().toggleHeading({ level: 3 }).run() },
    { id: 'bold', group: 2, title: 'Bold', label: 'Bold', icon: <Bold size={15} />, active: editor.isActive('bold'), run: () => chain().toggleBold().run() },
    { id: 'italic', group: 2, title: 'Italic', label: 'Italic', icon: <Italic size={15} />, active: editor.isActive('italic'), run: () => chain().toggleItalic().run() },
    { id: 'underline', group: 2, title: 'Underline', label: 'Underline', icon: <UnderlineIcon size={15} />, active: editor.isActive('underline'), run: () => chain().toggleUnderline().run() },
    { id: 'strike', group: 2, title: 'Strikethrough', label: 'Strikethrough', icon: <Strikethrough size={15} />, active: editor.isActive('strike'), run: () => chain().toggleStrike().run() },
    { id: 'highlight', group: 2, title: 'Highlight Text', label: 'Highlight', icon: <TextHighlightIcon size={15} />, active: editor.isActive('highlight'), run: () => chain().toggleHighlight().run() },
    { id: 'link', group: 2, title: editor.isActive('link') ? 'Edit Link' : 'Add Link', label: editor.isActive('link') ? 'Edit link' : 'Add link', icon: <LinkIcon size={15} />, active: editor.isActive('link'), run: onEditLink },
    { id: 'checklist', group: 3, title: 'Checklist', label: 'Checklist', icon: <CheckSquare size={15} />, active: editor.isActive('taskList'), run: () => chain().toggleTaskList().run() },
    { id: 'bullets', group: 3, title: 'Bullet List', label: 'Bullet list', icon: <List size={15} />, active: editor.isActive('bulletList'), run: () => chain().toggleBulletList().run() },
    { id: 'numbers', group: 3, title: 'Numbered List', label: 'Numbered list', icon: <ListOrdered size={15} />, active: editor.isActive('orderedList'), run: () => chain().toggleOrderedList().run() },
    { id: 'quote', group: 4, title: 'Blockquote', label: 'Quote', icon: <Quote size={15} />, active: editor.isActive('blockquote'), run: () => chain().toggleBlockquote().run() },
    { id: 'code', group: 4, title: 'Code Block', label: 'Code block', icon: <Code size={15} />, active: editor.isActive('codeBlock'), run: () => toggleUnifiedCodeBlock(editor) },
    { id: 'divider', group: 4, title: 'Horizontal Divider', label: 'Divider line', icon: <Minus size={15} />, run: () => chain().setHorizontalRule().run() },
    { id: 'photo', group: 5, title: 'Add Photo / Image', label: 'Add photo', icon: <ImagePlus size={15} />, run: () => imageInputRef.current?.click() },
    ...(isInTable
      ? [
          { id: 'deleteTable', group: 5, title: 'Delete Table', label: 'Delete table', icon: <TableIcon size={15} />, active: true, run: () => chain().deleteTable().run() },
          { id: 'addRow', group: 6, title: 'Add Row Below', label: 'Add row below', text: '+ Row', run: () => chain().addRowAfter().run() },
          { id: 'deleteRow', group: 6, title: 'Delete Row', label: 'Delete row', text: '- Row', danger: true, run: () => chain().deleteRow().run() },
          { id: 'addColumn', group: 6, title: 'Add Column Right', label: 'Add column right', text: '+ Col', run: () => chain().addColumnAfter().run() },
          { id: 'deleteColumn', group: 6, title: 'Delete Column', label: 'Delete column', text: '- Col', danger: true, run: () => chain().deleteColumn().run() },
        ]
      : [{ id: 'insertTable', group: 5, title: 'Insert Table (3x3)', label: 'Insert table', icon: <TableIcon size={15} />, run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() }]),
  ];
  const drawTools: ToolbarTool[] = [
    { id: 'lasso', group: 1, title: 'Lasso Select (Move, Resize, or Delete Portion of Drawing)', label: 'Select', icon: <Lasso size={14} />, active: activeDrawingTool === 'lasso', run: () => onChangeDrawingTool('lasso') },
    { id: 'stylus', group: 1, title: stylusOnly ? 'Stylus-Only Mode ON (Hand drawing blocked)' : 'Finger Drawing ON (Tap to lock to S-Pen / Apple Pencil only)', label: 'Stylus Only', icon: <Hand size={14} />, active: stylusOnly, run: onToggleStylusOnly },
    { id: 'clear', group: 1, title: 'Clear All Drawings', label: 'Clear All', icon: <Trash2 size={14} />, danger: true, disabled: !hasDrawings, run: onDrawingClear },
  ];
  const historyTools: ToolbarTool[] = [
    { id: 'undo', group: 0, title: 'Undo', label: 'Undo', icon: <Undo2 size={15} />, disabled: isPenMode ? !canDrawingUndo : !editor.can().undo(), run: () => (isPenMode ? onDrawingUndo() : chain().undo().run()) },
    { id: 'redo', group: 0, title: 'Redo', label: 'Redo', icon: <Redo2 size={15} />, disabled: isPenMode ? !canDrawingRedo : !editor.can().redo(), run: () => (isPenMode ? onDrawingRedo() : chain().redo().run()) },
  ];
  const ownTools = isPenMode ? drawTools : typeTools;
  const hiddenTools = [...historyTools, ...ownTools].filter((tool) => hiddenIds.includes(tool.id));

  const runTool = (tool: ToolbarTool) => {
    triggerHaptic();
    closePopovers();
    setIsMoreOpen(false);
    tool.run();
  };

  const toolClass = (tool: ToolbarTool) => {
    if (tool.group === 0) {
      return 'p-1.5 rounded-full shrink-0 text-[#213A50] dark:text-[#CBD8E3] hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60] disabled:opacity-30 disabled:pointer-events-none transition-colors outline-none phone:-order-2';
    }
    const color = tool.danger
      ? 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 disabled:pointer-events-none'
      : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60]';
    if (isPenMode) {
      return `flex items-center space-x-1 px-2.5 h-8 rounded-full font-medium transition-colors shrink-0 outline-none ${
        tool.active ? 'bg-apple-yellow dark:bg-[#2C4A68] text-white' : color
      }`;
    }
    if (tool.text) {
      return `px-2 h-7 rounded-full shrink-0 whitespace-nowrap text-[11px] font-semibold transition-colors outline-none ${
        tool.danger ? color : 'text-[#213A50] dark:text-[#A8CEF0] hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60]'
      }`;
    }
    return `${getBtnClass(Boolean(tool.active))} ${PHONE_FIRST.includes(tool.id) ? 'phone:-order-1' : ''}`;
  };

  const divider = (key: React.Key) => (
    <div key={key} className="phone:hidden h-4 w-px bg-[#D6CAB5] dark:bg-[#40546A] shrink-0 mx-0.5" />
  );

  const renderTools = (tools: ToolbarTool[], dividers = true) => {
    let lastGroup: number | null = null;
    return tools.flatMap((tool) => {
      const isHidden = hiddenIds.includes(tool.id);
      const button = (
        <button
          key={tool.id}
          type="button"
          data-tool={tool.id}
          data-group={tool.group}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => runTool(tool)}
          disabled={tool.disabled}
          title={tool.title}
          aria-label={tool.title}
          aria-hidden={isHidden || undefined}
          className={`${toolClass(tool)} ${isHidden ? 'absolute left-0 top-0 invisible' : ''}`}
        >
          {tool.icon}
          {tool.text}
          {isPenMode && showLabels && tool.group > 0 && <span>{tool.label}</span>}
        </button>
      );
      if (isHidden) return [button];
      const needsDivider = dividers && tool.group !== lastGroup;
      lastGroup = tool.group;
      return needsDivider ? [divider(`line-${tool.group}`), button] : [button];
    });
  };

  return (
    // Phones: a rounded bar under the note, with Draw beside it. It takes its own room, so it never covers what you type.
    <div ref={wrapperRef} className="md:contents order-last shrink-0 relative z-30 px-3.5 pt-1.5 pb-3 flex items-center gap-2.5 select-none">
    <div
      ref={toolbarScrollRef}
      role="group"
      aria-label="Note tools"
      className={`${canSwipe ? 'overflow-x-auto' : 'overflow-hidden'} relative flex flex-nowrap items-center gap-0.5 md:h-11 md:px-1.5 md:mt-3 md:self-center md:max-w-[calc(100%-24px)] md:rounded-full bg-kyoto-page dark:bg-kyoto-lineDark z-30 select-none text-xs shrink-0 no-scrollbar md:order-first phone:flex-1 phone:min-w-0 phone:h-[56px] phone:px-3 phone:gap-0.5 phone:rounded-full phone:shadow-[0_6px_18px_rgba(60,45,20,0.12)] phone:[&_button]:min-w-[42px] phone:[&_button]:h-[42px] phone:[&_button]:justify-center phone:[&_button]:flex phone:[&_button]:items-center phone:[&_button]:rounded-full phone:[&_svg]:w-5 phone:[&_svg]:h-5`}
    >
      {/* 1. Mode Switcher: Type vs Draw */}
      <div data-fixed className="phone:hidden flex items-center bg-[#E2D8C6] dark:bg-[#1B2632] rounded-full p-0.5 shrink-0">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPenMode(false)}
          aria-label="Type"
          title="Type (Keyboard Text Mode)"
          className={`h-7 flex items-center gap-1 px-2.5 rounded-full text-xs font-semibold transition-colors duration-75 outline-none ${
            !isPenMode
              ? 'bg-kyoto-card dark:bg-[#3A4D60] text-kyoto-ink dark:text-kyoto-inkDark'
              : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-[#213A50] dark:hover:text-white'
          }`}
        >
          <Keyboard size={13} />
          {!isPenMode && <span>Type</span>}
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setPenMode(true)}
          aria-label="Draw"
          title="Draw (Stylus & Pen Mode)"
          className={`h-7 flex items-center gap-1 px-2.5 rounded-full text-xs font-semibold transition-colors duration-75 outline-none ${
            isPenMode
              ? 'bg-apple-yellow dark:bg-[#2C4A68] text-white'
              : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:text-[#213A50] dark:hover:text-white'
          }`}
        >
          <PenIcon size={16} />
          {isPenMode && <span>Draw</span>}
        </button>
      </div>

      {renderTools(historyTools)}

      {/* 3. DRAWING MODE TOOLS (Samsung Notes Style with Double-Tap / 2nd-Click Popovers) */}
      {isPenMode ? (
        <>
          {divider('pens')}
          {/* Pen Button (Click to select, click again for color & thickness options) */}
          <div data-fixed className="relative shrink-0">
            <button
              ref={penButtonRef}
              type="button"
              onClick={togglePenPopover}
              title="Pen (Click to select, click again for color & thickness)"
              className={`flex items-center space-x-1 px-2.5 h-8 rounded-full font-medium transition-colors duration-75 outline-none focus:outline-none ${
                isPenActive
                  ? 'bg-apple-yellow dark:bg-[#2C4A68] text-white'
                  : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60]'
              }`}
            >
              {activeDrawingTool === 'highlighter' ? <HighlighterIcon size={18} /> : <PenIcon size={18} />}
              {showLabels && <span>{activeDrawingTool === 'highlighter' ? 'Highlighter' : 'Pen'}</span>}
              <div
                className="w-3.5 h-3.5 rounded-full border border-black/20 dark:border-white/40 phone:border-white/70 shadow-xs shrink-0 ml-0.5"
                style={{ backgroundColor: currentToolColor }}
              />
            </button>

            {/* Pen Options Popover */}
            {showPenPopover && penPos && typeof document !== 'undefined' && createPortal(
              <div
                ref={penPopoverRef}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  ...penPos,
                  zIndex: 9999999,
                  pointerEvents: 'auto',
                }}
                className="bg-kyoto-card dark:bg-kyoto-cardDark border border-kyoto-line dark:border-kyoto-lineDark rounded-[20px] overflow-y-auto shadow-xl p-3.5 text-xs w-72 select-none"
              >
                <div className="font-semibold text-kyoto-ink dark:text-kyoto-inkDark text-xs mb-2">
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

                <div className="font-semibold text-kyoto-ink dark:text-kyoto-inkDark text-xs mb-1.5">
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

                <div className="font-semibold text-kyoto-ink dark:text-kyoto-inkDark text-xs mb-1.5">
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
              </div>,
              document.body
            )}
          </div>

          {/* Eraser Button (Classic Eraser Icon; click to select, click again for Area vs Stroke & size) */}
          <div data-fixed className="relative shrink-0">
            <button
              ref={eraserButtonRef}
              type="button"
              onClick={toggleEraserPopover}
              title="Eraser (Click to select, click again for Area vs Stroke & size)"
              className={`flex items-center space-x-1 px-2.5 h-8 rounded-full font-medium transition-colors duration-75 outline-none focus:outline-none ${
                isEraserActive
                  ? 'bg-apple-yellow dark:bg-[#2C4A68] text-white'
                  : 'text-kyoto-muted dark:text-kyoto-mutedDark hover:bg-[#E2D8C6] dark:hover:bg-[#3A4D60]'
              }`}
            >
              <Eraser size={14} />
              {showLabels && <span>{activeDrawingTool === 'stroke_eraser' ? 'Stroke Eraser' : 'Eraser'}</span>}
            </button>

            {/* Eraser Options Popover */}
            {showEraserPopover && eraserPos && typeof document !== 'undefined' && createPortal(
              <div
                ref={eraserPopoverRef}
                onMouseDown={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  ...eraserPos,
                  zIndex: 9999999,
                  pointerEvents: 'auto',
                }}
                className="bg-kyoto-card dark:bg-kyoto-cardDark border border-kyoto-line dark:border-kyoto-lineDark rounded-[20px] overflow-y-auto shadow-xl p-3.5 text-xs w-64 select-none"
              >
                <div className="font-semibold text-kyoto-ink dark:text-kyoto-inkDark text-xs mb-2">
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

                <div className="font-semibold text-kyoto-ink dark:text-kyoto-inkDark text-xs mb-1.5">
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
                    setShowEraserPopover(false);
                  }}
                  disabled={!hasDrawings}
                  className="w-full flex items-center justify-center space-x-1.5 py-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-30 disabled:pointer-events-none font-medium transition-colors"
                >
                  <Trash2 size={13} />
                  <span>Clear All Drawings</span>
                </button>
              </div>,
              document.body
            )}
          </div>

          {renderTools(drawTools, false)}
        </>
      ) : (
        /* 4. TYPE MODE RICH TEXT TOOLS */
        renderTools(typeTools)
      )}

      {/* 5. Everything that didn't fit */}
      <button
        ref={moreButtonRef}
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          closePopovers();
          setIsMoreOpen((open) => !open);
        }}
        title="More tools"
        aria-label="More tools"
        aria-haspopup="menu"
        aria-expanded={isMoreOpen}
        aria-hidden={!hiddenTools.length || undefined}
        className={`${getBtnClass(isMoreOpen)} ${hiddenTools.length ? '' : 'absolute left-0 top-0 invisible'}`}
      >
        <MoreHorizontal size={15} />
      </button>
      <input type="file" ref={imageInputRef} accept="image/*" className="hidden" onChange={handleImageFileChange} />
    </div>
      {isMoreOpen && moreButtonRef.current && hiddenTools.length > 0 && (
        <ToolbarMenu anchor={moreButtonRef.current} tools={hiddenTools} onRun={runTool} onClose={closeMore} />
      )}
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPenMode(!isPenMode)}
        aria-label={isPenMode ? 'Back to typing' : 'Draw'}
        className="md:hidden w-14 h-14 shrink-0 rounded-full flex items-center justify-center bg-apple-yellow dark:bg-[#A8CEF0] text-white dark:text-kyoto-pageDark shadow-[0_6px_18px_rgba(60,45,20,0.2)] active:scale-95 transition-transform"
      >
        {isPenMode ? <Keyboard size={22} strokeWidth={1.8} /> : <PencilLine size={22} strokeWidth={1.8} />}
      </button>
    </div>
  );
};
