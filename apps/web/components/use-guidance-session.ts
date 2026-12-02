import { useCallback, useEffect, useRef, useState } from "react";
import { api, APIError, API_URL, REQUEST_BUDGET } from "../lib/api";
import { registerOfflineShell } from "../lib/offline-shell";
import {
  clearOfflinePack,
  restoreOfflinePack,
  saveOfflinePack,
  readOfflineLogoutIntent,
  setOfflineLogoutIntent,
  type OfflinePack,
  type OfflineSession,
  OFFLINE_TTL,
} from "../lib/offline-store";
import type { RouteState } from "../lib/route-state";
import type { Company, Guidance, Preferences, User } from "../lib/types";
import { useGuidanceBookmarks } from "./use-guidance-bookmarks";
import { rememberLoginRoute } from "./use-guidance-route";
import { useOfflineMapPreparation } from "./use-offline-map-preparation";

const logoutIntentKey = "guidance-offline-logout";
const resetOfflineKey = "guidance-offline-reset";
function localLogoutIntent(value?: boolean) {
  try {
    if (value === true) localStorage.setItem(logoutIntentKey, "1");
    if (value === false) localStorage.removeItem(logoutIntentKey);
    return localStorage.getItem(logoutIntentKey) === "1";
  } catch {
    return false;
  }
}
function announceOfflineReset() {
  try {
    localStorage.setItem(resetOfflineKey, `${Date.now()}:${Math.random()}`);
  } catch {}
}
function transportFailure(cause: unknown) {
  return (
    cause instanceof TypeError ||
    (typeof cause === "object" &&
      cause !== null &&
      "name" in cause &&
      cause.name === "AbortError")
  );
}
function sameProfile(first: Preferences, second: Preferences) {
  return (
    first.department === second.department &&
    first.grade === second.grade &&
    first.roster_number === second.roster_number
  );
}

export type GuidanceStatus = "loading" | "signed-out" | "ready" | "error";

export function useGuidanceSession() {
  const [user, setUser] = useState<User | null>(null);
  const [data, setData] = useState<Guidance | null>(null);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [status, setStatus] = useState<GuidanceStatus>("loading");
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [offlineSession, setOfflineSession] = useState<OfflineSession | null>(
    null,
  );
  const [offlineSavedAt, setOfflineSavedAt] = useState<number | null>(null);
  const [shellReady, setShellReady] = useState(false);
  const activeOfflineSession = useRef<OfflineSession | null>(null);
  const verifiedIdentity = useRef<User | null>(null);
  const loadRequest = useRef<AbortController | null>(null);
  const logoutInFlight = useRef<Promise<void> | null>(null);
  const authGeneration = useRef(0);
  const [busy, setBusy] = useState(false);
  const [settingNumber, setSettingNumber] = useState(false);
  const {
    bookmarkState,
    resetBookmarks,
    resetOptimisticBookmarks,
    toggleBookmark,
  } = useGuidanceBookmarks(authGeneration);
  const {
    offlinePreparation,
    setOfflinePreparation,
    cancelMapPreparation,
    prepareMaps,
  } = useOfflineMapPreparation(authGeneration);

  const clearDisplay = useCallback(
    (abortLoad = true) => {
      verifiedIdentity.current = null;
      activeOfflineSession.current = null;
      cancelMapPreparation();
      if (abortLoad) loadRequest.current?.abort();
      setData(null);
      setUser(null);
      setPreferences(null);
      setOfflineSession(null);
      setOfflineSavedAt(null);
      resetBookmarks();
      setSettingNumber(false);
    },
    [cancelMapPreparation, resetBookmarks],
  );
  const endSession = useCallback(
    (reason: "guest" | "expired") => {
      authGeneration.current++;
      clearDisplay();
      void clearOfflinePack().then(announceOfflineReset);
      setError(
        reason === "expired"
          ? "ログインの有効期限が切れました。もう一度ログインしてください。"
          : "",
      );
      setOffline(!navigator.onLine);
      setStatus("signed-out");
    },
    [clearDisplay],
  );
  const expireSession = useCallback(() => endSession("expired"), [endSession]);
  const markOffline = useCallback(() => {
    setOffline(true);
    setSettingNumber(false);
    resetOptimisticBookmarks();
  }, [resetOptimisticBookmarks]);
  const activatePack = useCallback(
    (pack: OfflinePack) => {
      activeOfflineSession.current = pack?.session ?? null;
      verifiedIdentity.current = pack.user;
      resetBookmarks(pack.bookmarks);
      setUser(pack.user);
      setData(pack.guidance);
      setPreferences(pack.preferences);
      setOfflineSession(pack.session);
      setOfflineSavedAt(pack.savedAt);
      setSettingNumber(false);
      setOffline(true);
      setError("");
      setStatus("ready");
    },
    [resetBookmarks],
  );
  const finishPendingLogout = useCallback(() => {
    if (logoutInFlight.current) return logoutInFlight.current;
    const request = (async () => {
      setBusy(true);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_BUDGET);
      try {
        const response = await fetch(`${API_URL}/auth/logout`, {
          method: "POST",
          credentials: "include",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        await setOfflineLogoutIntent(false);
        localLogoutIntent(false);
        setOffline(false);
      } catch {
        setError(
          "端末の保存データは削除しました。ログアウトの完了には接続が必要です。",
        );
      } finally {
        clearTimeout(timer);
        logoutInFlight.current = null;
        setBusy(false);
      }
    })();
    logoutInFlight.current = request;
    return request;
  }, []);
  const load = useCallback(async () => {
    const generation = ++authGeneration.current;
    loadRequest.current?.abort();
    cancelMapPreparation();
    const controller = new AbortController();
    loadRequest.current = controller;
    const timer = setTimeout(() => controller.abort(), REQUEST_BUDGET);
    if (!verifiedIdentity.current) setStatus("loading");
    else markOffline();
    setError("");
    let attemptedIdentity: User | null = null;
    let fallbackAllowed = true;
    try {
      if (localLogoutIntent() || (await readOfflineLogoutIntent())) {
        if (generation !== authGeneration.current) return;
        clearDisplay();
        setOffline(!navigator.onLine);
        setStatus("signed-out");
        if (navigator.onLine) void finishPendingLogout();
        return;
      }
      const identity = await api<{ user: User }>("/api/me", {
        signal: controller.signal,
      });
      if (generation !== authGeneration.current) return;
      attemptedIdentity = identity.user;
      let cached = await restoreOfflinePack();
      if (generation !== authGeneration.current) return;
      if (
        (cached && cached.user.sub !== identity.user.sub) ||
        (verifiedIdentity.current &&
          verifiedIdentity.current.sub !== identity.user.sub)
      ) {
        clearDisplay(false);
        setStatus("loading");
        await clearOfflinePack();
        if (generation !== authGeneration.current) return;
        announceOfflineReset();
        cached = null;
      }
      const results = await Promise.allSettled([
        api<Guidance>("/api/guidance", { signal: controller.signal }),
        api<{ company_ids: string[] }>("/api/bookmarks", {
          signal: controller.signal,
        }),
        api<Preferences>("/api/preferences", { signal: controller.signal }),
      ]);
      if (generation !== authGeneration.current) return;
      const denied = results.find(
        (item) =>
          item.status === "rejected" &&
          item.reason instanceof APIError &&
          (item.reason.status === 401 || item.reason.status === 403),
      );
      if (denied?.status === "rejected") throw denied.reason;
      const [guidanceResult, bookmarkResult, profileResult] = results;
      if (
        cached &&
        ((profileResult.status === "fulfilled" &&
          !sameProfile(profileResult.value, cached.preferences)) ||
          (guidanceResult.status === "fulfilled" &&
            guidanceResult.value.event.date !== cached.guidance.event.date))
      ) {
        clearDisplay(false);
        setStatus("loading");
        await clearOfflinePack();
        if (generation !== authGeneration.current) return;
        announceOfflineReset();
        cached = null;
        fallbackAllowed = false;
      }
      if (
        guidanceResult.status !== "fulfilled" ||
        bookmarkResult.status !== "fulfilled" ||
        profileResult.status !== "fulfilled"
      ) {
        const failed = results.find((item) => item.status === "rejected");
        if (
          failed?.status === "rejected" &&
          transportFailure(failed.reason) &&
          cached
        ) {
          if (generation === authGeneration.current) activatePack(cached);
          return;
        }
        throw failed?.status === "rejected" ? failed.reason : new Error();
      }
      const guidance = guidanceResult.value,
        bookmarks = bookmarkResult.value,
        profile = profileResult.value;
      const pack = await saveOfflinePack(
        {
          user: identity.user,
          guidance,
          preferences: profile,
          bookmarks: bookmarks.company_ids,
        },
        () => generation === authGeneration.current,
      );
      if (generation !== authGeneration.current) return;
      activeOfflineSession.current = pack?.session ?? null;
      verifiedIdentity.current = identity.user;
      resetBookmarks(bookmarks.company_ids);
      setUser(identity.user);
      setData(guidance);
      setPreferences(profile);
      setOfflineSession(pack?.session ?? null);
      setOfflineSavedAt(pack?.savedAt ?? Date.now());
      setSettingNumber(profile.roster_number === null);
      setOffline(false);
      setStatus("ready");
      if (pack) void prepareMaps(pack, generation, expireSession);
      else setOfflinePreparation("unavailable");
    } catch (cause) {
      if (generation !== authGeneration.current) return;
      if (
        cause instanceof APIError &&
        (cause.status === 401 || cause.status === 403)
      ) {
        const initialGuest =
          cause.status === 401 &&
          !attemptedIdentity &&
          !verifiedIdentity.current;
        endSession(initialGuest ? "guest" : "expired");
        return;
      }
      if (transportFailure(cause) && fallbackAllowed) {
        const cached = await restoreOfflinePack(attemptedIdentity?.sub);
        if (generation !== authGeneration.current) return;
        if (cached) {
          activatePack(cached);
          return;
        }
      }
      clearDisplay();
      setError(
        cause instanceof APIError
          ? cause.message
          : "保存済みの情報がありません。接続してからもう一度お試しください。",
      );
      setStatus("error");
    } finally {
      clearTimeout(timer);
      if (loadRequest.current === controller) loadRequest.current = null;
    }
  }, [
    activatePack,
    cancelMapPreparation,
    clearDisplay,
    endSession,
    expireSession,
    finishPendingLogout,
    markOffline,
    prepareMaps,
    resetBookmarks,
    setOfflinePreparation,
  ]);
  useEffect(() => {
    void load();
    return () => {
      authGeneration.current++;
      loadRequest.current?.abort();
      cancelMapPreparation();
    };
  }, [cancelMapPreparation, load]);
  useEffect(() => {
    void registerOfflineShell().then(setShellReady);
  }, []);
  useEffect(() => {
    const disconnected = () => {
      loadRequest.current?.abort();
      markOffline();
    };
    const reconnected = () => {
      void load();
    };
    const reset = (event: StorageEvent) => {
      if (event.key !== resetOfflineKey) return;
      authGeneration.current++;
      clearDisplay();
      setOffline(!navigator.onLine);
      setError(
        "アカウントまたは名簿設定が変更されました。接続してログインし直してください。",
      );
      setStatus("signed-out");
    };
    window.addEventListener("offline", disconnected);
    window.addEventListener("online", reconnected);
    window.addEventListener("storage", reset);
    return () => {
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("online", reconnected);
      window.removeEventListener("storage", reset);
    };
  }, [clearDisplay, load, markOffline]);
  useEffect(() => {
    if (!offlineSavedAt) return;
    const remaining =
      (offlineSession?.expiresAt ?? offlineSavedAt + OFFLINE_TTL) - Date.now();
    const timer = setTimeout(
      () => {
        if (!offline) {
          void load();
          return;
        }
        authGeneration.current++;
        clearDisplay();
        void clearOfflinePack().then(announceOfflineReset);
        setError(
          "保存済みの情報の有効期限が切れました。接続して更新してください。",
        );
        setStatus("error");
      },
      Math.max(0, remaining),
    );
    return () => clearTimeout(timer);
  }, [clearDisplay, load, offline, offlineSession, offlineSavedAt]);

  async function logout() {
    setBusy(true);
    setError("");
    localLogoutIntent(true);
    authGeneration.current++;
    clearDisplay();
    setOffline(!navigator.onLine);
    setStatus("signed-out");
    await Promise.all([setOfflineLogoutIntent(true), clearOfflinePack()]);
    announceOfflineReset();
    await finishPendingLogout();
    setBusy(false);
  }

  async function startLogin(target: RouteState) {
    localLogoutIntent(false);
    await setOfflineLogoutIntent(false);
    rememberLoginRoute(target);
    window.location.href = `${API_URL}/auth/start`;
  }

  async function toggleSave(company: Company) {
    if (offline) return;
    await toggleBookmark(company.id, {
      session: activeOfflineSession.current,
      onError: setError,
      onExpired: expireSession,
    });
  }
  async function reloadAfterRosterChange() {
    const generation = ++authGeneration.current;
    clearDisplay();
    setStatus("loading");
    await clearOfflinePack();
    if (generation !== authGeneration.current) return;
    announceOfflineReset();
    void load();
  }
  function configureRoster() {
    if (!offline) setSettingNumber(true);
  }

  return {
    user,
    data,
    preferences,
    status,
    error,
    offline,
    offlineSession,
    offlineSavedAt,
    offlinePreparation,
    shellReady,
    busy,
    settingNumber,
    bookmarkState,
    load,
    startLogin,
    logout,
    expireSession,
    markOffline,
    toggleSave,
    configureRoster,
    closeRoster: () => setSettingNumber(false),
    reloadAfterRosterChange,
  };
}
