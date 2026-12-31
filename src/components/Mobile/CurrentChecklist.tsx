import React, { useRef } from 'react';
import { Check } from 'lucide-react';
import type { Note } from '../../types/note';
import { useNotes } from '../../store/NotesContext';
import { parseChecklist, toggleChecklistTask } from '../../utils/checklistHtml';
import { triggerHaptic } from '../../utils/haptics';
import { useNoteGestures } from '../NotesList/useNoteGestures';

const SHOWN = 5;

/** The checklist in use, at the top of Checklists. Its tasks can be ticked without opening it. */
export const CurrentChecklist: React.FC<{ note: Note }> = ({ note }) => {
  const { updateNote } = useNotes();
  const { holdHandlers } = useNoteGestures(note);
  const { tasks } = parseChecklist(note.content, note.title);
  const done = tasks.filter((t) => t.checked).length;

  // A ticked task stays where it is while you're looking, so the next one doesn't jump under your finger
  const shownRef = useRef<string[]>([]);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const kept = shownRef.current.filter((id) => byId.has(id));
  const rest = [...tasks.filter((t) => !t.checked), ...tasks.filter((t) => t.checked)].filter((t) => !kept.includes(t.id));
  shownRef.current = [...kept, ...rest.map((t) => t.id)].slice(0, SHOWN);
  const hidden = tasks.length - shownRef.current.length;

  const toggle = (id: string) => {
    const updates = toggleChecklistTask(note.content, id);
    if (!updates) return;
    triggerHaptic();
    updateNote(note.id, updates);
  };

  return (
    <section
      aria-label={note.title}
      className="rounded-[26px] px-4 pt-[18px] pb-2 bg-kyoto-lift dark:bg-kyoto-liftDark text-white select-none"
    >
      <div {...holdHandlers} role="button" className="px-0.5 space-y-3 cursor-pointer active:opacity-80">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] leading-[18px] text-[#C3D2DF]">{note.isPinned ? 'Pinned' : 'Last used'}</p>
            <h4 className="truncate text-[21px] leading-[27px] font-medium">{note.title}</h4>
          </div>
          <p className="shrink-0 text-[27px] leading-[30px] font-light">
            {tasks.length - done}
            <span className="text-[13px] font-normal text-[#C3D2DF]"> left</span>
          </p>
        </div>
        <div className="h-1.5 rounded-full overflow-hidden bg-white/20">
          <div
            className="h-full rounded-full bg-white transition-[width] duration-200"
            style={{ width: `${tasks.length ? (done / tasks.length) * 100 : 0}%` }}
          />
        </div>
      </div>
      <div className="pt-2">
        {shownRef.current.map((id) => {
          const task = byId.get(id)!;
          return (
            <button
              key={id}
              type="button"
              role="checkbox"
              aria-checked={task.checked}
              onClick={() => toggle(id)}
              className="w-full min-h-[46px] py-1.5 px-0.5 flex items-center gap-3 text-left text-[15px] leading-5"
            >
              <span
                className={`w-6 h-6 shrink-0 rounded-full border-[1.8px] border-[#C3D2DF] flex items-center justify-center text-kyoto-lift ${
                  task.checked ? 'bg-white border-white' : ''
                }`}
              >
                {task.checked && <Check size={14} strokeWidth={3} />}
              </span>
              <span className={`min-w-0 line-clamp-2 break-words ${task.checked ? 'line-through text-[#C3D2DF]' : ''}`}>{task.text}</span>
            </button>
          );
        })}
        {(hidden > 0 || tasks.length === 0) && (
          <button
            type="button"
            onClick={holdHandlers.onClick}
            className="w-full h-11 px-0.5 text-left text-[13px] font-medium text-[#C3D2DF] active:opacity-70"
          >
            {tasks.length === 0 ? 'Add the first task' : `${hidden} more`}
          </button>
        )}
      </div>
    </section>
  );
};
