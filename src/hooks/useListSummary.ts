import { useNotes } from '../store/NotesContext';
import { isEditedToday } from '../utils/dateUtils';
import { isSealedNote } from '../utils/lockedNote';
import { parseChecklist } from '../utils/checklistHtml';

export const count = (n: number, name: string) => `${n} ${name}${n === 1 ? '' : 's'}`;

/** The title of the open section, and the grey line that goes with it */
export function useListSummary(): { title: string; subtitle: string } {
  const { filteredNotes, selectedFolderId, folders } = useNotes();
  const total = filteredNotes.length;
  const folder = folders.find((f) => f.id === selectedFolderId && f.id !== 'default');

  if (selectedFolderId === 'whiteboards') return { title: 'Whiteboards', subtitle: count(total, 'board') };
  if (selectedFolderId === 'checklists') {
    const left = filteredNotes
      .filter((n) => !n.isLocked && !isSealedNote(n))
      .reduce((sum, n) => sum + parseChecklist(n.content).tasks.filter((t) => !t.checked).length, 0);
    return { title: 'Checklists', subtitle: total === 0 ? 'No lists yet' : left === 0 ? 'All done' : `${count(left, 'task')} left` };
  }
  if (selectedFolderId === 'trash') return { title: 'Recently Deleted', subtitle: count(total, 'note') };
  const today = filteredNotes.filter((n) => isEditedToday(n.updatedAt)).length;
  return { title: folder?.name || 'Notes', subtitle: !folder && today > 0 ? `${today} edited today` : count(total, 'note') };
}
