import { useCallback, useRef, useState, type RefObject } from "react";
import { api, APIError } from "../lib/api";
import {
  updateOfflineBookmarks,
  type OfflineSession,
} from "../lib/offline-store";

type BookmarkState = {
  saved: Set<string>;
  retained: Set<string>;
  pending: Set<string>;
};

export function useGuidanceBookmarks(authGeneration: RefObject<number>) {
  const confirmedSaved = useRef(new Set<string>());
  const bookmarkRequests = useRef(new Set<string>());
  const [bookmarkState, setBookmarkState] = useState<BookmarkState>(() => ({
    saved: new Set(),
    retained: new Set(),
    pending: new Set(),
  }));
  const bookmarkSnapshot = useRef(bookmarkState);
  const updateBookmarks = useCallback(
    (update: (previous: BookmarkState) => BookmarkState) => {
      // Keep event handlers on the latest optimistic snapshot even before
      // React renders a batch of changes for different companies.
      const next = update(bookmarkSnapshot.current);
      bookmarkSnapshot.current = next;
      setBookmarkState(next);
    },
    [],
  );
  const resetOptimisticBookmarks = useCallback(() => {
    updateBookmarks(() => ({
      saved: new Set(confirmedSaved.current),
      retained: new Set(confirmedSaved.current),
      pending: new Set(),
    }));
  }, [updateBookmarks]);
  const resetBookmarks = useCallback(
    (companyIDs: string[] = []) => {
      confirmedSaved.current = new Set(companyIDs);
      resetOptimisticBookmarks();
    },
    [resetOptimisticBookmarks],
  );

  async function toggleBookmark(
    companyID: string,
    {
      session,
      onError,
      onExpired,
    }: {
      session: OfflineSession | null;
      onError: (message: string) => void;
      onExpired: () => void;
    },
  ) {
    const generation = authGeneration.current;
    const requestKey = `${generation}:${companyID}`;
    if (bookmarkRequests.current.has(requestKey)) return;
    bookmarkRequests.current.add(requestKey);
    const wasSaved = bookmarkSnapshot.current.saved.has(companyID);
    const wasRetained = bookmarkSnapshot.current.retained.has(companyID);
    onError("");
    updateBookmarks((previous) => {
      const nextSaved = new Set(previous.saved);
      if (wasSaved) nextSaved.delete(companyID);
      else nextSaved.add(companyID);
      return {
        saved: nextSaved,
        retained: new Set(previous.retained).add(companyID),
        pending: new Set(previous.pending).add(companyID),
      };
    });
    try {
      await api<void>(`/api/bookmarks/${encodeURIComponent(companyID)}`, {
        method: wasSaved ? "DELETE" : "PUT",
      });
      if (generation !== authGeneration.current) return;
      if (wasSaved) confirmedSaved.current.delete(companyID);
      else confirmedSaved.current.add(companyID);
      // Only the server-confirmed set reaches persistent storage; other
      // optimistic mutations are intentionally absent from this snapshot.
      if (session)
        void updateOfflineBookmarks(session, [...confirmedSaved.current]);
      updateBookmarks((previous) => {
        const next = new Set(previous.saved);
        if (wasSaved) next.delete(companyID);
        else next.add(companyID);
        return { ...previous, saved: next };
      });
    } catch (cause) {
      if (generation !== authGeneration.current) return;
      if (cause instanceof APIError && cause.status === 401) onExpired();
      else {
        // Roll back only this company; simultaneous changes to other
        // companies must remain visible and retain their own server result.
        updateBookmarks((previous) => {
          const nextSaved = new Set(previous.saved);
          const nextRetained = new Set(previous.retained);
          if (wasSaved) nextSaved.add(companyID);
          else nextSaved.delete(companyID);
          if (wasRetained) nextRetained.add(companyID);
          else nextRetained.delete(companyID);
          return {
            saved: nextSaved,
            retained: nextRetained,
            pending: previous.pending,
          };
        });
        onError(
          cause instanceof Error
            ? cause.message
            : "気になるを更新できませんでした。もう一度お試しください。",
        );
      }
    } finally {
      bookmarkRequests.current.delete(requestKey);
      if (generation === authGeneration.current) {
        updateBookmarks((previous) => {
          const pending = new Set(previous.pending);
          pending.delete(companyID);
          return { ...previous, pending };
        });
      }
    }
  }

  return {
    bookmarkState,
    resetBookmarks,
    resetOptimisticBookmarks,
    toggleBookmark,
  };
}
