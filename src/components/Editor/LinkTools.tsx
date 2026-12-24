import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Pencil, Unlink } from 'lucide-react';
import { triggerHaptic } from '../../utils/haptics';
import { closeOnBack } from '../../utils/backButton';
import { isTouchDevice } from '../../utils/device';
import { linkName, openLink, toLink } from '../../utils/links';

export interface OpenedLink {
  href: string;
  /** Where it is on the screen */
  rect: DOMRect;
  /** Where it is in the note. Null for a written-out address, which is changed by typing. */
  pos: number | null;
}

/** Shows where a link goes, with what can be done with it. */
export const LinkMenu: React.FC<{
  link: OpenedLink;
  onClose: () => void;
  onEdit: () => void;
  onRemove: () => void;
}> = ({ link, onClose, onEdit, onRemove }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const { width, height } = ref.current!.getBoundingClientRect();
    const { clientWidth, clientHeight } = document.documentElement;
    const below = link.rect.bottom + 6;
    const above = link.rect.top - height - 6;
    // On a phone the text cursor's handle sits below the link
    const isAbove = isTouchDevice() ? above > 56 : below + height > clientHeight - 8;
    setPlace({
      left: Math.max(8, Math.min(link.rect.left, clientWidth - width - 8)),
      top: Math.max(8, isAbove ? above : below),
    });
    setIsCopied(false);
  }, [link]);

  useEffect(() => {
    const onOutside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = () => closeRef.current();
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    const stopListening = closeOnBack(onKey);
    return () => {
      stopListening();
      document.removeEventListener('pointerdown', onOutside, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const action = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        triggerHaptic();
        onClick();
      }}
      className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg text-[#4A5D6E] dark:text-[#A9BCCD] hover:bg-black/5 dark:hover:bg-white/10"
    >
      {icon}
    </button>
  );

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label="Link"
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? 'visible' : 'hidden' }}
      className="fixed z-[140] max-w-[calc(100vw-16px)] flex items-center p-1 rounded-xl bg-[#FAF6EF] dark:bg-[#1C2733] border border-[#DFD3C0] dark:border-[#2C4054] shadow-lg select-none"
    >
      <button
        type="button"
        title={link.href}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          openLink(link.href);
          onClose();
        }}
        className="min-w-0 max-w-[15rem] h-10 px-3 flex items-center gap-2 rounded-lg text-sm font-semibold text-[#1F5F99] dark:text-[#8FC1EC] hover:bg-black/5 dark:hover:bg-white/10"
      >
        <ExternalLink size={16} className="shrink-0" />
        <span className="truncate">Open {linkName(link.href)}</span>
      </button>
      {action(isCopied ? 'Copied' : 'Copy link', isCopied ? <Check size={17} /> : <Copy size={17} />, () =>
        navigator.clipboard.writeText(link.href.replace(/^(mailto|tel):/, '')).then(() => setIsCopied(true), () => {})
      )}
      {link.pos !== null && (
        <>
          {action('Edit link', <Pencil size={17} />, onEdit)}
          {action('Remove link', <Unlink size={17} />, onRemove)}
        </>
      )}
    </div>,
    document.body
  );
};

/** Asks for a link's address and the text to show for it. */
export const LinkModal: React.FC<{
  href: string;
  text: string;
  onSave: (href: string, text: string) => void;
  onClose: () => void;
}> = ({ href, text, onSave, onClose }) => {
  // With a web address selected, that's most likely the link
  const [address, setAddress] = useState(() => href.replace(/^(mailto|tel):/, '') || (toLink(text) ? text : ''));
  const [label, setLabel] = useState(text);
  const [hasError, setHasError] = useState(false);
  const input =
    'w-full h-11 px-3 text-base md:text-sm rounded-lg bg-white dark:bg-[#121922] border border-[#DFD3C0] dark:border-[#2C4054] outline-none focus:border-[#213A50] dark:focus:border-[#7EAAD0]';

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => closeOnBack(() => closeRef.current()), []);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    // A phone number was opened without its "tel:"
    const typed = address.trim();
    const url = toLink(typed) || (/^\+?[\d\s()-]{5,}$/.test(typed) ? `tel:${typed.replace(/[^\d+]/g, '')}` : null);
    if (!url) return setHasError(true);
    triggerHaptic();
    onSave(url, label.trim() || typed);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 [app-region:no-drag]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-label={href ? 'Edit link' : 'Add link'}
        onSubmit={save}
        noValidate
        className="w-full max-w-sm p-5 space-y-3.5 rounded-2xl bg-[#FAF6EF] dark:bg-[#16202A] border border-apple-border dark:border-apple-borderDark shadow-2xl text-[#1C2B36] dark:text-[#E8EEF3]"
      >
        <h3 className="text-base font-semibold">{href ? 'Edit link' : 'Add link'}</h3>
        <label className="block space-y-1 text-sm">
          <span>Address</span>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            placeholder="example.com"
            value={address}
            onChange={(e) => {
              setAddress(e.target.value);
              setHasError(false);
            }}
            aria-invalid={hasError}
            className={input}
          />
          {hasError && (
            <span role="alert" className="block text-red-600 dark:text-red-400">
              That doesn't look like a web or email address.
            </span>
          )}
        </label>
        <label className="block space-y-1 text-sm">
          <span>Text to show</span>
          <input type="text" placeholder="Same as the address" value={label} onChange={(e) => setLabel(e.target.value)} className={input} />
        </label>
        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} className="flex-1 h-11 rounded-xl border border-[#DFD3C0] dark:border-[#2C4054] text-sm font-semibold">
            Cancel
          </button>
          <button type="submit" className="flex-1 h-11 rounded-xl bg-[#213A50] dark:bg-[#345A7D] text-white text-sm font-semibold">
            Save
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
