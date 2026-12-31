import React, { useEffect, useRef, useState } from 'react';
import type { Note } from '../../types/note';
import { useNotes } from '../../store/NotesContext';
import { triggerHaptic } from '../../utils/haptics';

/** Tap to open, hold to select, and swipe left to delete or right to pin (restore in Recently Deleted). */
export function useNoteGestures(note: Note) {
  const {
    setActiveNoteId,
    togglePinNote,
    deleteNote,
    restoreNote,
    isSelectionMode,
    selectedNoteIds,
    toggleSelectNote,
    enterSelectionMode,
  } = useNotes();

  const isChecked = selectedNoteIds.includes(note.id);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isLongPressRef = useRef(false);

  // Mobile Touch Swipe Gesture State
  const [swipeOffset, setSwipeOffset] = useState(0);
  const swipeOffsetRef = useRef(0);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const isSwipingRef = useRef(false);
  const hasTriggeredHapticRef = useRef(false);

  const startLongPress = () => {
    isLongPressRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      isLongPressRef.current = true;
      triggerHaptic();
      enterSelectionMode(note.id);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (isSelectionMode) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isSwipingRef.current = false;
    hasTriggeredHapticRef.current = false;
    startLongPress();
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (isSelectionMode || touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.touches[0].clientX - touchStartXRef.current;
    const dy = e.touches[0].clientY - touchStartYRef.current;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    // If scrolling vertically, let the parent scroll view handle it without triggering horizontal swipe
    if (!isSwipingRef.current && absY > 8 && absY * 1.3 > absX) {
      cancelLongPress();
      return;
    }

    // Require deliberate horizontal movement (at least 18px and dominant over vertical) to start swipe
    if (!isSwipingRef.current && absX > 18 && absX > absY * 1.5) {
      isSwipingRef.current = true;
      cancelLongPress();
    }

    if (isSwipingRef.current) {
      cancelLongPress();
      // Allow sliding across the entire note box (just like in Apple Notes)
      const sign = dx > 0 ? 1 : -1;
      const clamped = sign * Math.min(340, absX);

      // Trigger a subtle tactile haptic pulse exactly when crossing the full-swipe threshold (180px)
      const FULL_SWIPE_THRESHOLD = 180;
      if (Math.abs(clamped) >= FULL_SWIPE_THRESHOLD && !hasTriggeredHapticRef.current) {
        hasTriggeredHapticRef.current = true;
        triggerHaptic();
      } else if (Math.abs(clamped) < FULL_SWIPE_THRESHOLD) {
        hasTriggeredHapticRef.current = false;
      }

      swipeOffsetRef.current = clamped;
      setSwipeOffset(clamped);
    }
  };

  const handleTouchEnd = () => {
    cancelLongPress();
    const currentOffset = swipeOffsetRef.current;
    const wasSwiping = isSwipingRef.current;

    touchStartXRef.current = null;
    touchStartYRef.current = null;
    swipeOffsetRef.current = 0;
    hasTriggeredHapticRef.current = false;

    // Full swipe threshold: only delete or pin when swiped from one end to another (180px)
    const FULL_SWIPE_THRESHOLD = 180;

    if (wasSwiping) {
      if (currentOffset < -FULL_SWIPE_THRESHOLD) {
        // Swiped from right to left end: Delete note
        triggerHaptic();
        deleteNote(note.id);
      } else if (currentOffset > FULL_SWIPE_THRESHOLD) {
        // Swiped from left to right end: Pin or restore
        triggerHaptic();
        if (note.isTrash) {
          restoreNote(note.id);
        } else {
          togglePinNote(note.id);
        }
      }
    }

    setSwipeOffset(0);
    setTimeout(() => {
      isSwipingRef.current = false;
    }, 120);
  };

  const handleClick = (e: React.MouseEvent) => {
    if (isLongPressRef.current) {
      isLongPressRef.current = false;
      return;
    }
    if (isSelectionMode) {
      e.stopPropagation();
      toggleSelectNote(note.id);
    } else {
      setActiveNoteId(note.id);
    }
  };

  // A hold must not go on after the card is gone
  useEffect(() => cancelLongPress, []);

  const handleContextMenu = (e: React.MouseEvent) => {
    if (isSelectionMode) return;
    e.preventDefault();
    enterSelectionMode(note.id);
  };

  return {
    isSelectionMode,
    isChecked,
    swipeOffset,
    isSwiping: isSwipingRef.current,
    /** For cards that can't be swiped */
    holdHandlers: {
      onClick: handleClick,
      onTouchStart: startLongPress,
      onTouchEnd: cancelLongPress,
      onTouchMove: cancelLongPress,
      onTouchCancel: cancelLongPress,
      onContextMenu: handleContextMenu,
    },
    swipeHandlers: {
      onClick: handleClick,
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchEnd,
      onContextMenu: handleContextMenu,
    },
  };
}
