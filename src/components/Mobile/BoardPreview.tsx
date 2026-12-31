import React, { useMemo } from 'react';
import { DEFAULT_BOARD_COLOR, parseBoard } from '../../utils/whiteboard';

// Enough to recognise a board; a huge one shouldn't slow the list down
const MAX_ELEMENTS = 300;
const MAX_POINTS = 120;

// Colors come from the board, which may be someone else's: only plain colors, never an address
const darkFilter = 'dark:[filter:invert(93%)_hue-rotate(180deg)]';
const color = (value: unknown, fallback = 'none'): string =>
  typeof value === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/i.test(value) && value !== 'transparent' ? value : fallback;
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

type Box = { x1: number; y1: number; x2: number; y2: number };

const pointsOf = (e: any): [number, number][] => {
  const all: any[] = Array.isArray(e.points) ? e.points : [];
  const step = Math.max(1, Math.ceil(all.length / MAX_POINTS));
  return all.filter((_, i) => i % step === 0 || i === all.length - 1).map((p) => [num(e.x) + num(p?.[0]), num(e.y) + num(p?.[1])]);
};

const boxOf = (e: any): Box => {
  const points = pointsOf(e);
  if (points.length > 0) {
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  }
  const [x, y, w, h] = [num(e.x), num(e.y), num(e.width), num(e.height)];
  return { x1: Math.min(x, x + w), y1: Math.min(y, y + h), x2: Math.max(x, x + w), y2: Math.max(y, y + h) };
};

function shape(e: any, box: Box, files: Record<string, any>, thinnest: number): React.ReactNode {
  const { x1, y1, x2, y2 } = box;
  const [w, h, cx, cy] = [x2 - x1, y2 - y1, (x1 + x2) / 2, (y1 + y2) / 2];
  const stroke = color(e.strokeColor, '#1e1e1e');
  const style = { stroke, fill: color(e.backgroundColor), strokeWidth: Math.max(num(e.strokeWidth), thinnest) };
  switch (e.type) {
    case 'rectangle':
      return <rect x={x1} y={y1} width={w} height={h} rx={e.roundness ? Math.min(w, h, 128) * 0.2 : 0} {...style} />;
    case 'ellipse':
      return <ellipse cx={cx} cy={cy} rx={w / 2} ry={h / 2} {...style} />;
    case 'diamond':
      return <path d={`M${cx} ${y1}L${x2} ${cy}L${cx} ${y2}L${x1} ${cy}Z`} {...style} />;
    case 'line':
    case 'arrow':
    case 'freedraw':
      return <polyline points={pointsOf(e).map((p) => p.join(',')).join(' ')} {...style} fill={e.type === 'line' ? style.fill : 'none'} />;
    case 'text': {
      const size = num(e.fontSize) || 20;
      return String(e.text ?? '')
        .split('\n')
        .slice(0, 20)
        .map((line, i) => (
          <text key={i} x={x1} y={y1 + size * (0.95 + i * 1.25)} fontSize={size} fill={stroke}>
            {line.slice(0, 80)}
          </text>
        ));
    }
    case 'image': {
      const href = files[e.fileId]?.dataURL;
      return href ? <image href={href} x={x1} y={y1} width={w} height={h} preserveAspectRatio="none" className={darkFilter} /> : null;
    }
    default:
      return null;
  }
}

/**
 * A small picture of a whiteboard for the list. It's drawn from the board itself, in plain lines, because
 * loading the whole whiteboard editor just to show the list would be slow.
 */
export const BoardPreview: React.FC<{ value?: string }> = React.memo(({ value }) => {
  const board = useMemo(() => {
    const { elements, files, background } = parseBoard(value);
    const shown = elements.filter((e) => !e.isDeleted).slice(0, MAX_ELEMENTS);
    const boxes = shown.map(boxOf);
    if (shown.length === 0) return null;
    const x1 = Math.min(...boxes.map((b) => b.x1));
    const y1 = Math.min(...boxes.map((b) => b.y1));
    const w = Math.max(...boxes.map((b) => b.x2)) - x1;
    const h = Math.max(...boxes.map((b) => b.y2)) - y1;
    const pad = Math.max(w, h, 40) * 0.1;
    // Lines stay visible however far the picture is zoomed out (it's about 160 pixels wide)
    const thinnest = (Math.max(w, h * 1.3) + 2 * pad) / 110;
    return {
      viewBox: `${x1 - pad} ${y1 - pad} ${w + 2 * pad} ${h + 2 * pad}`,
      background: background === DEFAULT_BOARD_COLOR ? undefined : color(background, ''),
      shapes: shown.map((e, i) => {
        const b = boxes[i];
        const angle = (num(e.angle) * 180) / Math.PI;
        return (
          <g
            key={i}
            opacity={num(e.opacity ?? 100) / 100}
            transform={angle ? `rotate(${angle} ${(b.x1 + b.x2) / 2} ${(b.y1 + b.y2) / 2})` : undefined}
          >
            {shape(e, b, files, thinnest)}
          </g>
        );
      }),
    };
  }, [value]);

  return (
    <div
      aria-hidden="true"
      data-board-preview={board ? 'drawing' : 'empty'}
      className="aspect-[4/3] rounded-[17px] overflow-hidden bg-[#F4EDE0] dark:bg-[#141D27]"
    >
      {board && (
        // Dark mode turns a board's colors around, like the whiteboard itself does (and pictures back again)
        <div className={`w-full h-full ${darkFilter}`} style={{ backgroundColor: board.background || undefined }}>
          <svg viewBox={board.viewBox} className="w-full h-full pointer-events-none" strokeLinecap="round" strokeLinejoin="round">
            {board.shapes}
          </svg>
        </div>
      )}
    </div>
  );
});
BoardPreview.displayName = 'BoardPreview';
