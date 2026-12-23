import React, { useCallback, useState } from 'react';
import { ChevronDown, Link2, Loader2 } from 'lucide-react';
import { useAuth } from '../../store/AuthContext';
import { triggerHaptic } from '../../utils/haptics';
import { listSharedLinks, SharedLink, stopSharedLink } from '../../utils/shareUtils';

/** Settings: every link this account has shared, each with a way to turn it off */
export const SharedLinksRow: React.FC<{ rowClass: string }> = ({ rowClass }) => {
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [links, setLinks] = useState<SharedLink[] | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [error, setError] = useState<'load' | 'stop' | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLinks(null);
    setError(null);
    try {
      setLinks(await listSharedLinks(user.id));
    } catch (_) {
      setError('load');
    }
  }, [user]);

  const handleStop = async (slug: string) => {
    if (!user) return;
    triggerHaptic();
    setStopping(slug);
    setError(null);
    try {
      await stopSharedLink(slug, user.id);
      setLinks((prev) => prev && prev.filter((l) => l.slug !== slug));
    } catch (_) {
      setError('stop');
    } finally {
      setStopping(null);
    }
  };

  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => {
          if (!isOpen) load();
          setIsOpen(!isOpen);
        }}
        className={rowClass}
      >
        <span className="flex items-center gap-2.5">
          <Link2 size={15} className="text-[#213A50] dark:text-[#7EAAD0]" />
          Shared links
        </span>
        <ChevronDown size={15} className={`text-neutral-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="px-3.5 pb-3 pt-1 text-[11px] text-[#5A6E82] dark:text-[#8AA0B4]">
          {error === 'load' ? (
            <button type="button" onClick={load} className="min-h-[36px] font-semibold text-[#213A50] dark:text-[#7EAAD0]">
              Couldn't load your links. Try again
            </button>
          ) : links === null ? (
            <Loader2 size={14} className="animate-spin" />
          ) : links.length === 0 ? (
            <p>No notes are shared from this account.</p>
          ) : (
            <ul className="max-h-60 overflow-y-auto divide-y divide-[#DFD3C0]/70 dark:divide-[#263747]">
              {links.map((link) => (
                <li key={link.slug} className="py-1.5 flex items-center justify-between gap-3">
                  <a href={link.url} target="_blank" rel="noopener noreferrer" className="min-w-0 py-1">
                    <span className="block truncate text-xs font-medium text-[#1C2B36] dark:text-[#E8EEF3]">
                      {link.title}
                    </span>
                    <span>
                      {new Date(link.createdAt).toLocaleDateString(undefined, {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                  </a>
                  <button
                    type="button"
                    disabled={stopping !== null}
                    onClick={() => handleStop(link.slug)}
                    aria-label={`Stop sharing ${link.title}`}
                    className="shrink-0 min-h-[36px] px-2 text-xs font-semibold text-red-700 dark:text-red-300 disabled:opacity-50"
                  >
                    {stopping === link.slug ? 'Stopping...' : 'Stop'}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error === 'stop' && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              Couldn't stop sharing, so that link still works. Try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
