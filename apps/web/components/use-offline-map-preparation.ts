import { useCallback, useRef, useState, type RefObject } from "react";
import { APIError, REQUEST_BUDGET, documentURL } from "../lib/api";
import {
  readOfflineMap,
  saveOfflineMap,
  type OfflinePack,
} from "../lib/offline-store";

export type OfflinePreparation =
  | "preparing"
  | "ready"
  | "partial"
  | "unavailable";

export function useOfflineMapPreparation(authGeneration: RefObject<number>) {
  const [offlinePreparation, setOfflinePreparation] =
    useState<OfflinePreparation>("preparing");
  const preparationRequest = useRef<AbortController | null>(null);
  const cancelMapPreparation = useCallback(() => {
    preparationRequest.current?.abort();
  }, []);
  const prepareMaps = useCallback(
    async (
      pack: OfflinePack,
      generation: number,
      expireSession: () => void,
    ) => {
      cancelMapPreparation();
      const controller = new AbortController();
      preparationRequest.current = controller;
      setOfflinePreparation("preparing");
      const maps = pack.guidance.documents.filter(
        (item) => item.kind === "map" && item.mime_type.startsWith("image/"),
      );
      const results = await Promise.allSettled(
        maps.map(async (item) => {
          if (await readOfflineMap(pack.session, item.id)) return;
          const timer = setTimeout(() => controller.abort(), REQUEST_BUDGET);
          try {
            const signed = await documentURL(item.id, controller.signal);
            const response = await fetch(signed.url, {
              credentials: "omit",
              cache: "no-store",
              signal: controller.signal,
            });
            if (!response.ok) throw new Error("Map download failed");
            const blob = await response.blob();
            if (!blob.type.startsWith("image/") || !blob.size)
              throw new Error("Invalid map");
            if (
              generation !== authGeneration.current ||
              controller.signal.aborted
            )
              return;
            await saveOfflineMap(pack.session, item.id, blob);
            if (!(await readOfflineMap(pack.session, item.id)))
              throw new Error("Map was not saved");
          } catch (cause) {
            if (
              generation === authGeneration.current &&
              cause instanceof APIError &&
              (cause.status === 401 || cause.status === 403)
            )
              expireSession();
            throw cause;
          } finally {
            clearTimeout(timer);
          }
        }),
      );
      if (generation === authGeneration.current && !controller.signal.aborted)
        setOfflinePreparation(
          results.every((item) => item.status === "fulfilled")
            ? "ready"
            : "partial",
        );
      else if (generation === authGeneration.current)
        setOfflinePreparation("partial");
    },
    [authGeneration, cancelMapPreparation],
  );

  return {
    offlinePreparation,
    setOfflinePreparation,
    cancelMapPreparation,
    prepareMaps,
  };
}
