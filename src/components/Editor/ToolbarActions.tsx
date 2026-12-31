import React, { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { ToolbarPopover } from './ToolbarPopover';

export interface ToolbarAction {
  label: string;
  icon: React.ReactNode;
  run: (anchor: HTMLButtonElement) => void;
  title?: string;
  inlineLabel?: string;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  /** Higher values stay on the bar longer. Ties favor the earlier action. */
  priority?: number;
}

const GAP = 4;
const GROUP_GAP = 8;
const buttonClass = 'shrink-0 flex items-center gap-1 h-7 px-1.5 rounded-md transition-colors disabled:opacity-30 focus-visible:bg-apple-selected dark:focus-visible:bg-apple-selectedDark';

function colors(action: ToolbarAction) {
  if (action.danger) return 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40';
  if (action.active) return 'bg-[#E5DCCB] dark:bg-[#203448] text-[#213A50] dark:text-[#7EAAD0]';
  return 'text-[#5A6D7E] dark:text-[#8AA0B4] hover:bg-[#EBE2D3] dark:hover:bg-[#263747] hover:text-[#213A50] dark:hover:text-[#E8EEF3]';
}

interface ToolbarActionsProps {
  groups: ToolbarAction[][];
}

interface Tool {
  action: ToolbarAction;
  group: number;
  index: number;
}

function fitTools(tools: Tool[], widths: number[], available: number, moreWidth: number) {
  const ordered = [...tools].sort((a, b) => (b.action.priority ?? 0) - (a.action.priority ?? 0));
  const visible = new Set<number>();
  const groups = new Set<number>();
  let used = 0;

  for (const { group, index } of ordered) {
    if (groups.size) used += GAP;
    if (groups.size && !groups.has(group)) used += GROUP_GAP;
    used += widths[index];
    groups.add(group);
    if (used <= available - moreWidth - GAP) visible.add(index);
  }

  // The last tool may fit in place of the arrow.
  return used <= available ? new Set(tools.map(tool => tool.index)) : visible;
}

export function ToolbarActions({ groups }: ToolbarActionsProps) {
  const row = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const tools: Tool[] = groups
    .flatMap((group, i) => group.map(action => ({ action, group: i })))
    .map((tool, index) => ({ ...tool, index }));
  const [visible, setVisible] = useState(() => new Set<number>());
  // Only the grouping and priority affect fitting. Observe actual sizes, including label/font changes.
  const layout = tools.map(({ group, action }) => `${group}:${action.priority ?? 0}`).join(',');

  useLayoutEffect(() => {
    const strip = row.current!;
    const trigger = more.current!;
    const buttons = [...strip.querySelectorAll<HTMLButtonElement>('[data-tool]')];
    const measure = () => {
      const widths = buttons.map(button => button.getBoundingClientRect().width);
      setVisible(fitTools(tools, widths, strip.getBoundingClientRect().width, trigger.getBoundingClientRect().width));
      close();
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    observer.observe(trigger);
    buttons.forEach(button => observer.observe(button));
    return () => observer.disconnect();
  }, [layout, close]);

  const overflow = tools.filter(tool => !visible.has(tool.index));
  const hasOverflow = overflow.length > 0;
  let previousGroup: number | undefined;
  return (
    <div ref={row} style={{ gap: GAP }} className="flex flex-1 min-w-0 items-center relative whitespace-nowrap">
      {tools.map(({ action, group, index }) => {
        const shown = visible.has(index);
        const divider = shown && previousGroup !== undefined && group !== previousGroup;
        if (shown) previousGroup = group;
        // Off-row buttons stay measurable but aren't tabbable or exposed to assistive technology.
        return (
          <button
            key={index}
            data-tool=""
            type="button"
            aria-label={action.label}
            aria-pressed={action.active}
            title={shown ? action.title ?? action.label : undefined}
            disabled={action.disabled}
            onMouseDown={event => event.preventDefault()}
            onClick={event => action.run(event.currentTarget)}
            className={`${buttonClass} ${colors(action)} ${shown ? 'relative' : 'absolute invisible left-0'}`}
            style={{ marginLeft: divider ? GROUP_GAP : 0 }}
          >
            {divider && <span className="absolute h-3.5 w-px bg-apple-border dark:bg-apple-borderDark" style={{ left: -(GROUP_GAP + GAP) / 2 }} />}
            {action.icon}
            {action.inlineLabel && <span className="toolbar-label">{action.inlineLabel}</span>}
          </button>
        );
      })}
      <button
        ref={more}
        type="button"
        aria-label="More tools"
        title={hasOverflow ? 'More tools' : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onMouseDown={event => event.preventDefault()}
        onClick={() => setOpen(prev => !prev)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`${buttonClass} ${hasOverflow ? 'ml-auto' : 'absolute invisible left-0'} ${open ? 'bg-apple-yellow text-white dark:bg-[#2C4A68]' : 'text-apple-yellow dark:text-[#CBD8E3] bg-apple-selected dark:bg-apple-selectedDark hover:bg-[#DFD3C0] dark:hover:bg-[#2C4A68]'}`}
      >
        <ChevronDown size={17} className="rotate-180 md:rotate-0" />
      </button>
      {open && hasOverflow && more.current && (
        <ToolbarPopover anchor={more.current} menuId={menuId} onClose={close}>
          {overflow.map(({ group, action }, i) => (
            <React.Fragment key={action.label}>
              {i > 0 && group !== overflow[i - 1].group && (
                <div role="separator" className="my-1 mx-2 h-px bg-apple-border dark:bg-apple-borderDark" />
              )}
              <button
                aria-label={action.label}
                type="button"
                role={action.active === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={action.active}
                disabled={action.disabled}
                onClick={() => {
                  close();
                  action.run(more.current!);
                }}
                className={`w-full min-h-10 md:min-h-8 flex items-center gap-3 px-2.5 py-1.5 rounded-lg text-left text-sm md:text-xs disabled:opacity-40 focus-visible:bg-apple-selected dark:focus-visible:bg-apple-selectedDark ${colors(action)}`}
              >
                {action.icon}
                <span className="flex-1">{action.label}</span>
                {action.active && <Check size={14} />}
              </button>
            </React.Fragment>
          ))}
        </ToolbarPopover>
      )}
    </div>
  );
}
