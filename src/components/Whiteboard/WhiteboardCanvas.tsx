import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { CaptureUpdateAction, Excalidraw, getSceneVersion, MainMenu, restoreElements } from './excalidraw';
import { isTouchDevice } from '../../utils/device';
import { DEFAULT_BOARD_COLOR, parseBoard, serializeBoard } from '../../utils/whiteboard';

interface WhiteboardCanvasProps {
  value?: string;
  isDark: boolean;
  readOnly: boolean;
  /** Save the first change at once: an untouched new board is thrown away when it's closed */
  isNew: boolean;
  onSave: (json: string, elements: any[]) => void;
}

const SAVE_DELAY = 900;

export const WhiteboardCanvas: React.FC<WhiteboardCanvasProps> = ({ value, isDark, readOnly, isNew, onSave }) => {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const savedRef = useRef(value);
  const pendingRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const isNewRef = useRef(isNew);
  isNewRef.current = isNew;

  const initial = useMemo(() => {
    const scene = parseBoard(value);
    return { ...scene, elements: restoreElements(scene.elements, null) };
    // Only for the first render: later changes from other devices come in below
  }, []);
  const stateOf = (elements: readonly any[], background?: string) => `${getSceneVersion(elements)}|${background}`;
  const seenRef = useRef(stateOf(initial.elements, initial.background));

  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current?.();
    pendingRef.current = null;
  }, []);

  const handleChange = useCallback(
    (elements: readonly any[], appState: any, files: any) => {
      if (readOnly) return;
      const seen = stateOf(elements, appState.viewBackgroundColor);
      if (seen === seenRef.current) return; // Only scrolled, zoomed or selected something
      seenRef.current = seen;
      pendingRef.current = () => {
        const kept = elements.filter((e) => !e.isDeleted);
        const usedFiles: Record<string, any> = {};
        for (const e of kept) if (e.type === 'image' && e.fileId && files[e.fileId]) usedFiles[e.fileId] = files[e.fileId];
        const json = serializeBoard({ elements: kept, files: usedFiles, background: appState.viewBackgroundColor });
        if (json === savedRef.current) return;
        savedRef.current = json;
        onSaveRef.current(json, kept);
      };
      // Not while something is still being drawn or typed, unless it would otherwise be lost
      if (isNewRef.current && elements.some((e) => !e.isDeleted)) return flush();
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, SAVE_DELAY);
    },
    [readOnly, flush]
  );

  // The other device's version of this board arrived
  useEffect(() => {
    const api = apiRef.current;
    if (!api || value === savedRef.current || pendingRef.current) return;
    savedRef.current = value;
    const scene = parseBoard(value);
    const elements = restoreElements(scene.elements, null);
    seenRef.current = stateOf(elements, scene.background);
    api.addFiles(Object.values(scene.files));
    api.updateScene({
      elements,
      appState: { viewBackgroundColor: scene.background || DEFAULT_BOARD_COLOR },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [value]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  return (
    <Excalidraw
      excalidrawAPI={(api) => {
        apiRef.current = api;
      }}
      initialData={{
        elements: initial.elements,
        files: initial.files,
        appState: { viewBackgroundColor: initial.background },
        scrollToContent: true,
      }}
      onChange={handleChange}
      theme={isDark ? 'dark' : 'light'}
      viewModeEnabled={readOnly}
      autoFocus={!readOnly}
      aiEnabled={false}
      validateEmbeddable={false}
      UIOptions={{
        canvasActions: { export: false, loadScene: false, saveToActiveFile: false, saveAsImage: false, toggleTheme: false },
      }}
    >
      <MainMenu>
        {!readOnly && <MainMenu.DefaultItems.ClearCanvas />}
        {/* A list of keyboard shortcuts */}
        {!isTouchDevice() && <MainMenu.DefaultItems.Help />}
        {!readOnly && (
          <>
            <MainMenu.Separator />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </>
        )}
      </MainMenu>
    </Excalidraw>
  );
};

export default WhiteboardCanvas;
