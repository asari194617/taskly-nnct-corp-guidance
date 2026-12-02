"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import {
  api,
  APIError,
  API_URL,
  REQUEST_BUDGET,
  documentURL,
} from "../lib/api";
import {
  defaultRoute,
  readRoute,
  routeHref,
  isAppPath,
  type RouteState,
  type View,
} from "../lib/route-state";
import type { Company, Guidance, Preferences, User } from "../lib/types";
import { Icon, type IconName } from "./icons";
import VenueMap from "./venue-map";
import HeaderActions from "./header-actions";
import HomeDashboard from "./home-dashboard";
import FirstVisitTour from "./first-visit-tour";
import GuestIntroduction from "./guest-introduction";
import LoginDialog from "./login-dialog";
import { useEventTime } from "./use-event-time";
import {
  clearOfflinePack,
  restoreOfflinePack,
  saveOfflinePack,
  readOfflineLogoutIntent,
  setOfflineLogoutIntent,
  updateOfflineBookmarks,
  readOfflineMap,
  saveOfflineMap,
  type OfflinePack,
  type OfflineSession,
  OFFLINE_TTL,
} from "../lib/offline-store";
import { registerOfflineShell } from "../lib/offline-shell";
import { OfflineProvider } from "./offline-context";
import { FavoritePendingProvider, MapCompanyPanel } from "./company-details";
import CompanyDialog from "./company-dialog";
import CompanySearchView from "./company-search-view";
import FavoritesView from "./favorites-view";
import { Message } from "./guidance-feedback";
import InformationView from "./information-view";
import RosterDialog from "./roster-dialog";
import ScheduleView from "./schedule-view";
import { interceptLink } from "../lib/intercept-link";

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

const returnKey = "guidance-return-route";
const navigation: { id: View; title: string; short: string; icon: IconName }[] =
  [
    { id: "home", title: "ホーム", short: "ホーム", icon: "home" },
    { id: "search", title: "探す", short: "探す", icon: "search" },
    { id: "schedule", title: "スケジュール", short: "予定", icon: "calendar" },
    { id: "map", title: "会場マップ", short: "マップ", icon: "map" },
    {
      id: "plan",
      title: "気になる",
      short: "気になる",
      icon: "bookmark",
    },
  ];
function Brand({ homeHref }: { homeHref: string }) {
  return (
    <a
      className="brand"
      href={homeHref}
      aria-label="Taskly 企業ガイダンス ホーム"
    >
      {/* biome-ignore lint/performance/noImgElement: The fixed SVG logo is served unchanged from R2; this static export has no image optimization server. */}
      <img
        className="brand-logo"
        src="/taskly-logo.svg"
        width={558}
        height={160}
        alt="Taskly"
      />
      <span className="brand-caption">企業ガイダンス</span>
    </a>
  );
}

type BookmarkState = {
  saved: Set<string>;
  retained: Set<string>;
  pending: Set<string>;
};

export default function GuidanceApp({
  initialView = "home",
}: {
  initialView?: View;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [data, setData] = useState<Guidance | null>(null);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const eventTime = useEventTime(data?.event.date, data?.schedule);
  const [status, setStatus] = useState<
    "loading" | "signed-out" | "ready" | "error"
  >("loading");
  const [error, setError] = useState("");
  const [loginRoute, setLoginRoute] = useState<RouteState | null>(null);
  const [offline, setOffline] = useState(false);
  const [offlineSession, setOfflineSession] = useState<OfflineSession | null>(
    null,
  );
  const [offlineSavedAt, setOfflineSavedAt] = useState<number | null>(null);
  const [offlinePreparation, setOfflinePreparation] = useState<
    "preparing" | "ready" | "partial" | "unavailable"
  >("preparing");
  const [shellReady, setShellReady] = useState(false);
  const activePack = useRef<OfflinePack | null>(null);
  const verifiedIdentity = useRef<User | null>(null);
  const confirmedSaved = useRef(new Set<string>());
  const loadRequest = useRef<AbortController | null>(null);
  const logoutInFlight = useRef<Promise<void> | null>(null);
  const preparationRequest = useRef<AbortController | null>(null);

  const [route, setRoute] = useState<RouteState>({
    ...defaultRoute,
    view: initialView,
  });
  const routeRef = useRef(route);
  const [bookmarkState, setBookmarkState] = useState<BookmarkState>(() => ({
    saved: new Set(),
    retained: new Set(),
    pending: new Set(),
  }));
  const bookmarkSnapshot = useRef(bookmarkState);
  const saved = bookmarkState.saved;
  const retainedFavoriteIDs = bookmarkState.retained;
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
  const resetBookmarks = useCallback(
    (companyIDs: string[] = []) => {
      updateBookmarks(() => ({
        saved: new Set(companyIDs),
        retained: new Set(companyIDs),
        pending: new Set(),
      }));
    },
    [updateBookmarks],
  );
  const authGeneration = useRef(0);
  const [busy, setBusy] = useState(false);
  const [settingNumber, setSettingNumber] = useState(false);
  const bookmarkRequests = useRef(new Set<string>());
  const mapReturnFocus = useRef<HTMLElement | null>(null);
  const mainContent = useRef<HTMLElement>(null);
  const [firstVisitTourActive, setFirstVisitTourActive] = useState(true);
  const mapInteraction = useRef<"pointer" | "keyboard">("keyboard");
  const panelKeyboardFocus = useRef(true);
  const returnMapFocus = useCallback(() => {
    const previous = mapReturnFocus.current;
    if (
      previous?.isConnected &&
      !previous.matches(":disabled") &&
      !previous.closest("[hidden], [inert]")
    ) {
      previous.focus({ preventScroll: true });
      if (document.activeElement === previous) return;
    }
    document
      .querySelector<HTMLElement>(
        '.venue-map[data-mode="fullscreen"] .venue-map-viewport',
      )
      ?.focus({ preventScroll: true });
  }, []);
  const changeRoute = useCallback(
    (patch: Partial<RouteState>, replace = false) => {
      const next = {
        ...routeRef.current,
        ...patch,
        ...(patch.session !== undefined && patch.sessionExplicit === undefined
          ? { sessionExplicit: true }
          : {}),
      };
      const href = routeHref(next);
      if (href !== window.location.pathname + window.location.search) {
        // Fresh state lets Next synchronize its canonical URL before copying
        // its internal history flags; reusing history.state bypasses that sync.
        if (replace) window.history.replaceState({}, "", href);
        else window.history.pushState({}, "", href);
      }
      routeRef.current = next;
      setRoute(next);
    },
    [],
  );
  useEffect(() => {
    let target =
      routeHref(readRoute(window.location.search, window.location.pathname)) +
      window.location.hash;
    try {
      const intent = window.sessionStorage.getItem(returnKey);
      window.sessionStorage.removeItem(returnKey);
      if (
        window.location.pathname === "/" &&
        !window.location.search &&
        intent
      ) {
        const intended = new URL(intent, window.location.origin);
        if (
          intended.origin === window.location.origin &&
          isAppPath(intended.pathname)
        ) {
          target =
            routeHref(readRoute(intended.search, intended.pathname)) +
            intended.hash;
        }
      }
    } catch {
      /* Browsing still works when session storage is unavailable. */
    }
    if (
      target !==
      window.location.pathname + window.location.search + window.location.hash
    ) {
      window.history.replaceState({}, "", target);
    }
    const sync = () => {
      const current = readRoute(
        window.location.search,
        window.location.pathname,
      );
      routeRef.current = current;
      setRoute(current);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    const title =
      route.view === "info"
        ? "配布資料の案内"
        : navigation.find((item) => item.id === route.view)?.title || "ホーム";
    document.title = `${title} | 企業ガイダンス | Taskly`;
  }, [route.view]);
  const clearDisplay = useCallback(
    (abortLoad = true) => {
      verifiedIdentity.current = null;
      activePack.current = null;
      preparationRequest.current?.abort();
      if (abortLoad) loadRequest.current?.abort();
      setData(null);
      setUser(null);
      setPreferences(null);
      setOfflineSession(null);
      setOfflineSavedAt(null);
      confirmedSaved.current = new Set();
      resetBookmarks();
      setSettingNumber(false);
    },
    [resetBookmarks],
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
    resetBookmarks([...confirmedSaved.current]);
  }, [resetBookmarks]);
  const activatePack = useCallback(
    (pack: OfflinePack) => {
      activePack.current = pack;
      verifiedIdentity.current = pack.user;
      confirmedSaved.current = new Set(pack.bookmarks);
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
  const prepareMaps = useCallback(
    async (pack: OfflinePack, generation: number) => {
      preparationRequest.current?.abort();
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
    [expireSession],
  );
  const load = useCallback(async () => {
    const generation = ++authGeneration.current;
    loadRequest.current?.abort();
    preparationRequest.current?.abort();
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
      activePack.current = pack;
      verifiedIdentity.current = identity.user;
      confirmedSaved.current = new Set(bookmarks.company_ids);
      resetBookmarks(bookmarks.company_ids);
      setUser(identity.user);
      setData(guidance);
      setPreferences(profile);
      setOfflineSession(pack?.session ?? null);
      setOfflineSavedAt(pack?.savedAt ?? Date.now());
      setSettingNumber(profile.roster_number === null);
      setOffline(false);
      setStatus("ready");
      if (pack) void prepareMaps(pack, generation);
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
    clearDisplay,
    endSession,
    finishPendingLogout,
    markOffline,
    prepareMaps,
    resetBookmarks,
  ]);
  useEffect(() => {
    void load();
    return () => {
      authGeneration.current++;
      loadRequest.current?.abort();
      preparationRequest.current?.abort();
    };
  }, [load]);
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
  async function toggleSave(company: Company) {
    if (offline) return;
    const session = activePack.current?.session;
    const generation = authGeneration.current;
    const requestKey = `${generation}:${company.id}`;
    if (bookmarkRequests.current.has(requestKey)) return;
    bookmarkRequests.current.add(requestKey);
    const wasSaved = bookmarkSnapshot.current.saved.has(company.id);
    const wasRetained = bookmarkSnapshot.current.retained.has(company.id);
    setError("");
    updateBookmarks((previous) => {
      const nextSaved = new Set(previous.saved);
      if (wasSaved) nextSaved.delete(company.id);
      else nextSaved.add(company.id);
      return {
        saved: nextSaved,
        retained: new Set(previous.retained).add(company.id),
        pending: new Set(previous.pending).add(company.id),
      };
    });
    try {
      await api<void>(`/api/bookmarks/${encodeURIComponent(company.id)}`, {
        method: wasSaved ? "DELETE" : "PUT",
      });
      if (generation !== authGeneration.current) return;
      if (wasSaved) confirmedSaved.current.delete(company.id);
      else confirmedSaved.current.add(company.id);
      // Only the server-confirmed set reaches persistent storage; other
      // optimistic mutations are intentionally absent from this snapshot.
      if (session)
        void updateOfflineBookmarks(session, [...confirmedSaved.current]);
      updateBookmarks((previous) => {
        const next = new Set(previous.saved);
        if (wasSaved) next.delete(company.id);
        else next.add(company.id);
        return { ...previous, saved: next };
      });
    } catch (cause) {
      if (generation !== authGeneration.current) return;
      if (cause instanceof APIError && cause.status === 401) expireSession();
      else {
        // Roll back only this company; simultaneous changes to other
        // companies must remain visible and retain their own server result.
        updateBookmarks((previous) => {
          const nextSaved = new Set(previous.saved);
          const nextRetained = new Set(previous.retained);
          if (wasSaved) nextSaved.add(company.id);
          else nextSaved.delete(company.id);
          if (wasRetained) nextRetained.add(company.id);
          else nextRetained.delete(company.id);
          return {
            saved: nextSaved,
            retained: nextRetained,
            pending: previous.pending,
          };
        });
        setError(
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
          pending.delete(company.id);
          return { ...previous, pending };
        });
      }
    }
  }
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
  function requireLogin(view: View = "search") {
    setLoginRoute({ ...routeRef.current, view, company: "" });
  }
  async function startLogin(target: RouteState = routeRef.current) {
    localLogoutIntent(false);
    await setOfflineLogoutIntent(false);
    try {
      window.sessionStorage.setItem(returnKey, routeHref(target));
    } catch {}
    window.location.href = `${API_URL}/auth/start`;
  }
  function navigate(view: View) {
    if (status !== "ready") {
      requireLogin(view);
      return;
    }
    changeRoute({ view, company: "" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function openCompany(company: Company) {
    changeRoute(
      routeRef.current.view === "map"
        ? { company: company.id, focus: company.id, session: company.session }
        : { company: company.id },
    );
  }
  function closeCompany() {
    changeRoute({ company: "" }, true);
  }
  function mapCompany(company: Company) {
    changeRoute({
      view: "map",
      company: "",
      focus: company.id,
      session: company.session,
      q: "",
      industries: [],
      saved: false,
      assigned: false,
    });
  }
  const ready = status === "ready" && data && user && preferences;
  const selected = data?.companies.find(
    (company) => company.id === route.company,
  );
  const assignment = data?.assignments.find(
    (item) =>
      item.department === preferences?.department &&
      item.grade === preferences?.grade &&
      item.number === preferences?.roster_number,
  );
  const assignedIDs = useMemo(
    () => new Set(assignment?.visits.map((visit) => visit.company_id) || []),
    [assignment],
  );
  const effectiveRoute = useMemo<RouteState>(
    () =>
      route.sessionExplicit
        ? route
        : {
            ...route,
            session:
              (route.view === "map"
                ? data?.companies.find(
                    (company) => company.id === (route.company || route.focus),
                  )?.session
                : undefined) ||
              eventTime.automaticSession ||
              "all",
          },
    [route, eventTime.automaticSession, data?.companies],
  );
  function menu(mobile: boolean) {
    return (
      <nav
        className={mobile ? "mobile-navigation" : "desktop-navigation"}
        aria-label={mobile ? "モバイルナビゲーション" : "メインナビゲーション"}
      >
        <ul>
          {navigation.map((item) => (
            <li
              key={item.id}
              data-current={route.view === item.id ? "true" : undefined}
            >
              <TextLink
                href={routeHref({ ...route, view: item.id, company: "" })}
                data-tour-target={item.id}
                variant={route.view === item.id ? undefined : "subtle"}
                icon={
                  mobile ? (
                    <Icon
                      name={item.icon}
                      size={23}
                      filled={route.view === item.id}
                    />
                  ) : undefined
                }
                aria-current={route.view === item.id ? "page" : undefined}
                onClick={(event) =>
                  interceptLink(event, () => navigate(item.id))
                }
              >
                {mobile ? item.short : item.title}
                {item.id === "plan" && saved.size > 0 ? (
                  <span
                    role="status"
                    className="saved-count"
                    aria-label={`気になる${saved.size}件`}
                  >
                    {saved.size}
                  </span>
                ) : null}
              </TextLink>
            </li>
          ))}
        </ul>
      </nav>
    );
  }
  return (
    <OfflineProvider
      value={{
        offline,
        session: offlineSession,
        savedAt: offlineSavedAt,
        onOffline: markOffline,
      }}
    >
      <FavoritePendingProvider value={bookmarkState.pending}>
        <a className="skip-link" href="#main">
          本文へ移動
        </a>
        <header className="topbar">
          <div className="header-brand">
            <Brand
              homeHref={routeHref({ ...route, view: "home", company: "" })}
            />
          </div>
          {(ready || status === "signed-out") && menu(false)}
          <div className="header-right">
            {ready && (
              <HeaderActions
                name={user.name}
                rosterNumber={preferences.roster_number}
                busy={busy}
                currentView={route.view}
                onConfigure={() => {
                  if (!offline) setSettingNumber(true);
                }}
                onInformation={() => {
                  changeRoute({ view: "info", company: "" });
                  window.scrollTo({ top: 0, behavior: "instant" });
                }}
                onLogout={() => void logout()}
              />
            )}
          </div>
        </header>
        {ready && (
          <div
            role="status"
            aria-label="オフライン用データ"
            className={offline && ready ? "offline-availability" : "sr-only"}
            data-state={
              offline
                ? "offline"
                : offlinePreparation === "ready"
                  ? shellReady
                    ? "ready"
                    : "preparing"
                  : offlinePreparation
            }
            data-offline={offline ? "true" : "false"}
          >
            {offline
              ? "オフライン・保存済みの情報を表示中"
              : offlinePreparation === "ready" && shellReady
                ? "オフライン用データを保存済み"
                : offlinePreparation === "unavailable"
                  ? "この端末にはオフライン用データを保存できません"
                  : offlinePreparation === "partial"
                    ? "一部の地図はまだ保存されていません"
                    : "オフライン用データを保存しています"}
            {offlineSavedAt && (
              <span className="sr-only">
                {" "}
                保存日時 {new Date(offlineSavedAt).toLocaleString("ja-JP")}
              </span>
            )}
          </div>
        )}
        {!ready ? (
          <main id="main" className="welcome-main">
            <GuestIntroduction
              enabled={status === "signed-out"}
              onRequireLogin={() => requireLogin()}
            >
              <div className="welcome-action">
                {status === "loading" ? (
                  <div className="loading-line" role="status">
                    <span className="spinner" />
                    ログイン状態を確認しています
                  </div>
                ) : (
                  <>
                    {error && <Message error>{error}</Message>}
                    {status === "signed-out" ? (
                      <Button
                        size="large"
                        disabled={busy || offline}
                        onClick={() => void startLogin()}
                      >
                        学校のメールアドレスでログイン
                      </Button>
                    ) : (
                      <Button size="large" onClick={() => void load()}>
                        もう一度接続する
                      </Button>
                    )}
                  </>
                )}
              </div>
            </GuestIntroduction>
          </main>
        ) : (
          <>
            <main
              id="main"
              ref={mainContent}
              tabIndex={-1}
              className={route.view === "map" ? "map-main" : "main-content"}
              data-offline={offline ? "true" : "false"}
              onPointerDownCapture={() => {
                if (route.view === "map") mapInteraction.current = "pointer";
              }}
              onKeyDownCapture={() => {
                if (route.view === "map") mapInteraction.current = "keyboard";
              }}
            >
              {error && !selected && (
                <div className="top-error">
                  <Message error>{error}</Message>
                </div>
              )}
              {route.company && !selected && (
                <div className="top-error">
                  <Message error>企業が見つかりません。</Message>
                  <TextButton onClick={closeCompany}>閉じる</TextButton>
                </div>
              )}
              {route.view === "home" && (
                <HomeDashboard
                  key={`${user.sub}:${preferences.department}:${preferences.grade}:${preferences.roster_number}:${data.event.date}`}
                  data={data}
                  preferences={preferences}
                  assignment={assignment}
                  savedIDs={saved}
                  route={effectiveRoute}
                  eventTime={eventTime}
                  onRouteChange={changeRoute}
                  onSelectCompany={openCompany}
                  onSaveCompany={toggleSave}
                  onConfigure={() => {
                    if (!offline) setSettingNumber(true);
                  }}
                  onExpired={expireSession}
                />
              )}
              {route.view === "search" && (
                <CompanySearchView
                  data={data}
                  saved={saved}
                  assignedIDs={assignedIDs}
                  route={effectiveRoute}
                  onRouteChange={changeRoute}
                  onSave={toggleSave}
                  onSelect={openCompany}
                />
              )}
              {route.view === "schedule" && (
                <ScheduleView
                  data={data}
                  assignment={assignment}
                  route={route}
                  onSelect={openCompany}
                  onInformation={() => navigate("info")}
                  eventTime={eventTime}
                />
              )}
              {route.view === "map" && (
                <VenueMap
                  documents={data.documents}
                  companies={data.companies}
                  session={effectiveRoute.session === "PM" ? "PM" : "AM"}
                  selectedCompanyId={route.company || route.focus}
                  search={route.q}
                  industries={route.industries}
                  mode="fullscreen"
                  boothTourEnabled={
                    !settingNumber && !selected && !firstVisitTourActive
                  }
                  detailPanelOpen={Boolean(selected && !settingNumber)}
                  detailPanel={
                    selected && !settingNumber ? (
                      <MapCompanyPanel
                        company={selected}
                        saved={saved.has(selected.id)}
                        assigned={assignedIDs.has(selected.id)}
                        onSave={() => toggleSave(selected)}
                        notification={
                          error ? <Message error>{error}</Message> : undefined
                        }
                        focusOnOpen={panelKeyboardFocus.current}
                        onClose={closeCompany}
                        returnFocus={returnMapFocus}
                      />
                    ) : undefined
                  }
                  onlySaved={route.saved}
                  onlyAssigned={route.assigned}
                  onFiltersChange={(patch) =>
                    changeRoute(
                      patch,
                      typeof patch.q === "string" &&
                        Object.keys(patch).length === 1,
                    )
                  }
                  savedCompanyIds={saved}
                  assignedCompanyIds={assignedIDs}
                  onSelectCompany={(company) => {
                    const active = document.activeElement;
                    if (
                      active instanceof HTMLElement &&
                      active !== document.body
                    )
                      mapReturnFocus.current = active;
                    panelKeyboardFocus.current =
                      mapInteraction.current === "keyboard";
                    changeRoute({
                      company: company.id,
                      focus: company.id,
                      session: company.session,
                    });
                  }}
                  onSessionChange={(session) =>
                    changeRoute({ session, company: "", focus: "" })
                  }
                  onExpired={expireSession}
                />
              )}
              {route.view === "plan" && (
                <FavoritesView
                  data={data}
                  saved={saved}
                  retainedFavoriteIDs={retainedFavoriteIDs}
                  assignment={assignment}
                  assignedIDs={assignedIDs}
                  rosterNumber={preferences.roster_number}
                  route={route}
                  onSave={toggleSave}
                  onSelect={openCompany}
                  onConfigure={() => {
                    if (!offline) setSettingNumber(true);
                  }}
                  onFind={() => {
                    changeRoute({
                      ...defaultRoute,
                      view: "search",
                      session: routeRef.current.session,
                      sessionExplicit: routeRef.current.sessionExplicit,
                    });
                    window.scrollTo({ top: 0, behavior: "instant" });
                  }}
                />
              )}
              {route.view === "info" && (
                <InformationView
                  data={data}
                  onExpired={expireSession}
                  scope={`${user.sub}:${preferences.department}:${preferences.grade}:${preferences.roster_number}`}
                />
              )}
            </main>
            {menu(true)}
          </>
        )}
        {!ready && status === "signed-out" && menu(true)}
        {loginRoute && !ready && (
          <LoginDialog
            onClose={() => setLoginRoute(null)}
            onLogin={() => void startLogin(loginRoute)}
            disabled={busy || offline}
          />
        )}
        {ready && settingNumber && (
          <RosterDialog
            number={preferences.roster_number}
            onClose={() => setSettingNumber(false)}
            onExpired={expireSession}
            onSaved={async () => {
              const generation = ++authGeneration.current;
              clearDisplay();
              setStatus("loading");
              await clearOfflinePack();
              if (generation !== authGeneration.current) return;
              announceOfflineReset();
              void load();
            }}
          />
        )}
        {ready && selected && !settingNumber && route.view !== "map" && (
          <CompanyDialog
            company={selected}
            error={error}
            saved={saved.has(selected.id)}
            assigned={assignedIDs.has(selected.id)}
            route={route}
            onSave={() => toggleSave(selected)}
            onClose={closeCompany}
            onMap={() => mapCompany(selected)}
            data={data}
            savedCompanyIds={saved}
            assignedCompanyIds={assignedIDs}
            onSelect={openCompany}
            onExpired={expireSession}
          />
        )}
        {ready && !settingNumber && !selected && (
          <FirstVisitTour
            returnFocusRef={mainContent}
            onVisibilityChange={setFirstVisitTourActive}
          />
        )}
      </FavoritePendingProvider>
    </OfflineProvider>
  );
}
