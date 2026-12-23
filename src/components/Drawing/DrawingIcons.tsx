import React from 'react';

/**
 * The pen and highlighter, drawn upright and tilted 45°. The toolbar and the drawing cursors share these
 * shapes, so the tool in the bar is the one that follows the pointer.
 */
const TILT = 'rotate(45 12 12)';
const PEN_BODY = 'M9 17V1.5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2V17l-3 7.5Z';
const PEN_DETAIL = 'M9 5h6M9 17h6';
const PEN_INK = 'M10.6 21h2.8L12 24.5Z';
const PEN_NIB = 'M9 17h6l-3 7.5Z';
const HIGHLIGHTER_BODY = 'M7.75 12.5V1a1.5 1.5 0 0 1 1.5-1.5h5.5a1.5 1.5 0 0 1 1.5 1.5v11.5L14.5 17h-5Z';
const HIGHLIGHTER_DETAIL = 'M7.75 12.5h8.5';
const HIGHLIGHTER_INK = 'M9.5 17h5v3l-5 3Z';

interface IconProps {
  size?: number;
  className?: string;
}

const Icon: React.FC<IconProps & { children: React.ReactNode }> = ({ size = 18, className, children }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const PenIcon: React.FC<IconProps> = (props) => (
  <Icon {...props}>
    <g transform={TILT}>
      <path d={PEN_BODY} />
      <path d={PEN_DETAIL} />
      <path d={PEN_INK} fill="currentColor" />
    </g>
  </Icon>
);

export const HighlighterIcon: React.FC<IconProps> = (props) => (
  <Icon {...props}>
    <g transform={TILT}>
      <path d={HIGHLIGHTER_BODY} />
      <path d={HIGHLIGHTER_DETAIL} />
      <path d={HIGHLIGHTER_INK} fill="currentColor" />
    </g>
    <path d="M12.5 21.5H21" strokeWidth={2.5} />
  </Icon>
);

const CURSOR_SIZE = 28;

/** A mouse cursor whose tip shows the ink color. The hotspot is the point that touches the paper. */
export function getToolCursor(tool: 'pen' | 'highlighter', ink: string, theme?: 'light' | 'dark'): string {
  const outline = theme === 'dark' ? '#F1F5F9' : '#1C2B36';
  const body = theme === 'dark' ? '#25394C' : '#FFFFFF';
  const [shape, detail, tip, hotspot] =
    tool === 'pen'
      ? [PEN_BODY, PEN_DETAIL, PEN_NIB, '4 24']
      : [HIGHLIGHTER_BODY, HIGHLIGHTER_DETAIL, HIGHLIGHTER_INK, '6 22'];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CURSOR_SIZE}" height="${CURSOR_SIZE}" viewBox="0 0 24 24">` +
    `<g transform="${TILT}" stroke="${outline}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${shape}" fill="${body}"/><path d="${detail}" fill="none"/><path d="${tip}" fill="${ink}"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hotspot}, crosshair`;
}
