// Everything from Excalidraw comes through here, so it is only downloaded when a whiteboard is opened
import '@excalidraw/excalidraw/index.css';
import './whiteboard.css';
import {
  CaptureUpdateAction,
  Excalidraw,
  exportToBlob,
  getSceneVersion,
  MainMenu,
  restoreElements,
} from '@excalidraw/excalidraw';
import type { WhiteboardScene } from '../../utils/whiteboard';

// Its handwriting fonts are part of the app (see vite.config.ts), so they also work offline
// Found from this file's own address, because a shared link's page is at /s/…
(window as any).EXCALIDRAW_ASSET_PATH = import.meta.env.DEV
  ? `${window.location.origin}/excalidraw/`
  : new URL(/* @vite-ignore */ '../excalidraw/', import.meta.url).toString();

export { CaptureUpdateAction, Excalidraw, getSceneVersion, MainMenu, restoreElements };

export async function renderBoard(scene: WhiteboardScene): Promise<Blob> {
  if (scene.elements.length === 0) throw new Error('This whiteboard is empty.');
  return exportToBlob({
    elements: restoreElements(scene.elements, null),
    files: scene.files,
    appState: { exportBackground: true, viewBackgroundColor: scene.background },
    exportPadding: 24,
    mimeType: 'image/png',
    getDimensions: (width: number, height: number) => {
      // Sharp, but within what a phone can turn into a picture
      const scale = Math.min(2, 4096 / Math.max(width, height));
      return { width: width * scale, height: height * scale, scale };
    },
  });
}
