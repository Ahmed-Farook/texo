import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import {
  WIDGET_COLORS,
  WidgetAppearanceConfig,
  getOpenAtLogin,
  getWidgetAppearance,
  openAppearanceSettings,
  setOpenAtLogin,
  setWidgetAppearance,
  systemHidesWidgetColors,
} from '../../utils/widgetSync';

interface WidgetSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WidgetSettingsModal: React.FC<WidgetSettingsModalProps> = ({ isOpen, onClose }) => {
  const [config, setConfig] = useState<WidgetAppearanceConfig | null>(null);
  const [openAtLogin, setOpenAtLoginState] = useState<boolean | null>(null);
  const [colorsHidden, setColorsHidden] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getWidgetAppearance().then((loaded) => {
      if (!cancelled) setConfig(loaded);
    });
    getOpenAtLogin().then((enabled) => {
      if (!cancelled) setOpenAtLoginState(enabled);
    });
    // Checked again on return from System Settings
    const checkStyle = () => {
      systemHidesWidgetColors().then((hidden) => {
        if (!cancelled) setColorsHidden(hidden);
      });
    };
    checkStyle();
    window.addEventListener('focus', checkStyle);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', checkStyle);
    };
  }, [isOpen]);

  if (!isOpen || !config) return null;

  // Dragging the slider fires many changes; redrawing the widgets for each one would stutter
  const update = (partial: Partial<WidgetAppearanceConfig>) => {
    const next = { ...config, ...partial };
    setConfig(next);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => setWidgetAppearance(next), 120);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[160] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-150 [app-region:no-drag]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-sm max-h-[90vh] overflow-y-auto bg-[#FAF6EF] dark:bg-[#16202A] rounded-2xl shadow-2xl border border-apple-border dark:border-apple-borderDark text-[#1C2B36] dark:text-[#E8EEF3] animate-in zoom-in-95 duration-150"
        role="dialog"
        aria-modal="true"
        aria-label="Widgets"
      >
        <div className="flex items-center gap-1 px-3 pt-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic();
              onClose();
            }}
            aria-label="Back to settings"
            className="w-10 h-10 flex items-center justify-center rounded-full text-[#5A6E82] dark:text-[#8AA0B4] active:bg-black/5 dark:active:bg-white/5 transition-colors"
          >
            <ChevronLeft size={20} />
          </button>
          <h3 className="text-base font-semibold">Widgets</h3>
        </div>

        <div className="px-5 pt-4 pb-6 space-y-7">
          {colorsHidden && (
            <div className="p-3 rounded-xl text-xs leading-relaxed bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-200">
              <p>
                Your Mac's icon and widget style is Clear or Tinted, so macOS hides the colors of every widget. Choose
                Default or Dark in Appearance to see the color you pick here.
              </p>
              <button type="button" onClick={openAppearanceSettings} className="mt-2 font-semibold underline underline-offset-2">
                Open Appearance settings
              </button>
            </div>
          )}
          <div role="radiogroup" aria-label="Color" className="grid grid-cols-2 gap-3">
            {WIDGET_COLORS.map((color) => {
              const selected = config.color === color.id;
              return (
                <button
                  key={color.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => {
                    triggerHaptic();
                    update({ color: color.id });
                  }}
                  style={{ backgroundColor: color.background, color: color.text }}
                  className={`h-20 px-3.5 pb-3 rounded-xl flex items-end justify-between text-sm font-medium transition-shadow ${
                    selected
                      ? 'ring-2 ring-offset-2 ring-[#213A50] dark:ring-[#7EAAD0] ring-offset-[#FAF6EF] dark:ring-offset-[#16202A]'
                      : 'ring-1 ring-[#DFD3C0] dark:ring-[#2C4054]'
                  }`}
                >
                  {color.label}
                  {selected && <Check size={16} strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>

          <div>
            <div className="flex items-baseline justify-between text-sm">
              <label htmlFor="widget-opacity" className="font-medium">
                Opacity
              </label>
              <span className="tabular-nums text-[#5A6E82] dark:text-[#8AA0B4]">{config.opacity}%</span>
            </div>
            <input
              id="widget-opacity"
              type="range"
              min={0}
              max={100}
              step={5}
              value={config.opacity}
              onChange={(e) => update({ opacity: Number(e.target.value) })}
              className="mt-3 w-full accent-[#213A50] dark:accent-[#7EAAD0] cursor-pointer"
            />
          </div>

          {openAtLogin !== null && (
            <label className="flex items-start justify-between gap-4 text-sm cursor-pointer">
              <span>
                <span className="font-medium">Open texō at login</span>
                <span className="block mt-0.5 text-xs text-[#5A6E82] dark:text-[#8AA0B4]">
                  Runs in the background so the widget stays in sync.
                </span>
              </span>
              <input
                type="checkbox"
                checked={openAtLogin}
                onChange={async (e) => setOpenAtLoginState(await setOpenAtLogin(e.target.checked))}
                className="mt-0.5 w-4 h-4 shrink-0 accent-[#213A50] dark:accent-[#7EAAD0]"
              />
            </label>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
