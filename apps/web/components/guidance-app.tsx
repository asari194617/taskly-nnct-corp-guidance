"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { Checkbox } from "@openameba/spindle-ui/Form/Checkbox";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import { SegmentedControl } from "@openameba/spindle-ui/SegmentedControl";
import { TextField } from "@openameba/spindle-ui/Form/TextField";
import { InlineNotification } from "@openameba/spindle-ui/InlineNotification";
import { api, APIError, API_URL } from "../lib/api";
import {
  defaultRoute,
  readRoute,
  routeHref,
  isAppPath,
  type RouteState,
  type View,
} from "../lib/route-state";
import type {
  Assignment,
  Company,
  Guidance,
  Preferences,
  User,
} from "../lib/types";
import { Icon, type IconName } from "./icons";
import VenueMap from "./venue-map";
import HeaderActions from "./header-actions";
import IncrementalCompanyList from "./incremental-company-list";
import IndustryChips from "./industry-chips";
import HomeDashboard from "./home-dashboard";
import FirstVisitTour from "./first-visit-tour";
import GuestIntroduction from "./guest-introduction";
import { useDocumentNavigation } from "./use-document-navigation";
import { useEventTime } from "./use-event-time";
import { formatScheduleTime, type EventTimeState } from "../lib/event-time";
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
import { OfflineProvider, useOffline } from "./offline-context";
import { documentURL } from "../lib/api";
import {
  CompanyDetailContent,
  FavoriteButton,
  FavoritePendingProvider,
  MapCompanyPanel,
} from "./company-details";

const logoutIntentKey = "guidance-offline-logout";
const resetOfflineKey = "guidance-offline-reset";
const requestBudget = 15_000;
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

function Message({
  children,
  error = false,
}: {
  children: ReactNode;
  error?: boolean;
}) {
  return (
    <InlineNotification.Frame
      visible
      variant={error ? "error" : "information"}
      role={error ? "alert" : "status"}
    >
      <InlineNotification.Icon>
        <Icon name="info" />
      </InlineNotification.Icon>
      <InlineNotification.Text>{children}</InlineNotification.Text>
    </InlineNotification.Frame>
  );
}
function intercept(event: MouseEvent<HTMLAnchorElement>, action: () => void) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  action();
}
function timeLabel(value: string) {
  return formatScheduleTime(value);
}
function sessionLabel(value: string) {
  return value === "AM" ? "午前" : value === "PM" ? "午後" : value;
}
function normalized(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ja").replace(/\s+/g, "");
}

function withContentKeys<T>(items: T[], content: (item: T) => string) {
  const occurrences = new Map<string, number>();
  return items.map((item) => {
    const text = content(item);
    const occurrence = occurrences.get(text) || 0;
    occurrences.set(text, occurrence + 1);
    return { item, key: JSON.stringify([text, occurrence]) };
  });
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
      const timer = setTimeout(() => controller.abort(), requestBudget);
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
          const timer = setTimeout(() => controller.abort(), requestBudget);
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
    const timer = setTimeout(() => controller.abort(), requestBudget);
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
  function navigate(view: View) {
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
                onClick={(event) => intercept(event, () => navigate(item.id))}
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
          {ready && menu(false)}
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
            <GuestIntroduction>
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
                        onClick={async () => {
                          localLogoutIntent(false);
                          await setOfflineLogoutIntent(false);
                          try {
                            window.sessionStorage.setItem(
                              returnKey,
                              routeHref(routeRef.current),
                            );
                          } catch {}
                          window.location.href = `${API_URL}/auth/start`;
                        }}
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
                <Companies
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
                <Schedule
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
                <Plan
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
                <Information
                  data={data}
                  onExpired={expireSession}
                  scope={`${user.sub}:${preferences.department}:${preferences.grade}:${preferences.roster_number}`}
                />
              )}
            </main>
            {menu(true)}
          </>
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

function RosterDialog({
  number,
  onClose,
  onSaved,
  onExpired,
}: {
  number: number | null;
  onClose: () => void;
  onSaved: (profile: Preferences) => void;
  onExpired: () => void;
}) {
  const { offline } = useOffline();
  const mounted = useRef(false);
  const request = useRef<AbortController | null>(null);
  const ref = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(number === null ? "" : String(number)),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    mounted.current = true;
    ref.current?.showModal();
    input.current?.focus();
    return () => {
      mounted.current = false;
      request.current?.abort();
      ref.current?.close();
    };
  }, []);
  async function save() {
    if (offline || pending || !mounted.current) return;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 99) {
      setError("名簿番号を確認してください。");
      return;
    }
    setPending(true);
    setError("");
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), requestBudget);
    try {
      const profile = await api<Preferences>("/api/preferences", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roster_number: parsed }),
        signal: controller.signal,
      });
      if (mounted.current && !controller.signal.aborted) onSaved(profile);
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof APIError && cause.status === 401) onExpired();
      else
        setError(
          cause instanceof Error
            ? cause.message
            : "保存できませんでした。もう一度お試しください。",
        );
    } finally {
      clearTimeout(timer);
      if (mounted.current) setPending(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="roster-dialog"
      aria-labelledby="roster-title"
      onCancel={(event) => {
        if (pending) event.preventDefault();
        else onClose();
      }}
    >
      <form
        className="dialog-inner"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 id="roster-title">名簿番号の設定</h2>
        <p className="roster-class">Ec4</p>
        <label htmlFor="roster-number">名簿番号</label>
        <TextField
          ref={input}
          id="roster-number"
          type="number"
          inputMode="numeric"
          min="1"
          max="99"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required
          disabled={pending}
          hasError={Boolean(error)}
          aria-describedby={error ? "roster-error" : undefined}
        />
        {error && (
          <div id="roster-error">
            <Message error>{error}</Message>
          </div>
        )}
        <div className="dialog-actions">
          <TextButton type="button" onClick={onClose} disabled={pending}>
            {number === null ? "あとで" : "キャンセル"}
          </TextButton>
          <Button type="submit" disabled={pending}>
            {pending ? "保存中" : "保存する"}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
function IndustryFilter({
  options,
  selected,
  onChange,
}: {
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="industry-filter">
        <Button
          variant="outlined"
          layout="fullWidth"
          aria-expanded={open}
          aria-controls={open ? "company-industry-options" : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          <span>業種{selected.length ? ` · ${selected.length}件` : ""}</span>
          <Icon name={open ? "minus" : "plus"} size={18} />
        </Button>
      </div>
      {open && (
        <div className="industry-options" id="company-industry-options">
          <IndustryChips
            options={options}
            selected={selected}
            onChange={onChange}
          />
          {selected.length > 0 && (
            <TextButton onClick={() => onChange([])}>業種を解除</TextButton>
          )}
        </div>
      )}
    </>
  );
}

function Companies({
  data,
  saved,
  assignedIDs,
  route,
  onRouteChange,
  onSave,
  onSelect,
}: {
  data: Guidance;
  saved: Set<string>;
  assignedIDs: Set<string>;
  route: RouteState;
  onRouteChange: (patch: Partial<RouteState>, replace?: boolean) => void;
  onSave: (company: Company) => Promise<void>;
  onSelect: (company: Company) => void;
}) {
  const industries = useMemo(
    () =>
      [
        ...new Set(data.companies.flatMap((company) => company.industries)),
      ].sort((a, b) => a.localeCompare(b, "ja")),
    [data],
  );
  const filtered = useMemo(
    () =>
      data.companies.filter(
        (company) =>
          (route.session === "all" || company.session === route.session) &&
          (!route.industries.length ||
            route.industries.some((industry) =>
              company.industries.includes(industry),
            )) &&
          (!route.saved || saved.has(company.id)) &&
          (!route.q.trim() ||
            normalized(
              `${company.name} ${company.booth} ${company.industries.join(" ")}`,
            ).includes(normalized(route.q))),
      ),
    [data, route, saved],
  );
  const ordered = useMemo(
    () => [...filtered].sort((a, b) => a.name.localeCompare(b.name, "ja")),
    [filtered],
  );
  const listKey = JSON.stringify([
    "search",
    route.q,
    route.session,
    [...route.industries].sort(),
    route.saved,
  ]);
  return (
    <>
      <div className="view-heading">
        <h1>探す</h1>
      </div>
      <section className="company-search" aria-label="企業の検索と絞り込み">
        <div className="search-row">
          <label className="search-field" htmlFor="company-search">
            <span className="sr-only">企業名・業種・ブース番号で検索</span>
            <span className="company-search-icon" aria-hidden="true">
              <Icon name="search" size={20} />
            </span>
            <TextField
              id="company-search"
              type="search"
              placeholder="企業名・業種・ブース番号で検索"
              value={route.q}
              onChange={(event) =>
                onRouteChange({ q: event.target.value }, true)
              }
            />
          </label>
          <IndustryFilter
            options={industries}
            selected={route.industries}
            onChange={(industries) => onRouteChange({ industries })}
          />
        </div>
        <div className="filter-row">
          <fieldset className="session-tabs">
            <legend>参加時間帯</legend>
            <SegmentedControl
              selectedId={route.session}
              options={[
                { id: "all", label: "すべて" },
                { id: "AM", label: "午前の部" },
                { id: "PM", label: "午後の部" },
              ]}
              onClick={(_, session) =>
                onRouteChange({ session: session as RouteState["session"] })
              }
            />
          </fieldset>
          <div className="saved-filter">
            <Checkbox
              checked={route.saved}
              onChange={(event) =>
                onRouteChange({ saved: event.target.checked })
              }
            >
              気になるのみ
            </Checkbox>
          </div>
        </div>
      </section>
      <div className="results-label" aria-live="polite">
        <span>
          <strong>{filtered.length}</strong> 社
        </span>
      </div>
      {filtered.length ? (
        <IncrementalCompanyList companies={ordered} resetKey={listKey}>
          {(company) => (
            <CompanyCard
              key={company.id}
              company={company}
              saved={saved.has(company.id)}
              assigned={assignedIDs.has(company.id)}
              route={route}
              onSave={() => onSave(company)}
              onSelect={() => onSelect(company)}
            />
          )}
        </IncrementalCompanyList>
      ) : (
        <Empty title="条件に合う企業が見つかりません">
          <Button
            variant="outlined"
            onClick={() =>
              onRouteChange({
                q: "",
                session: "all",
                industries: [],
                saved: false,
              })
            }
          >
            条件をリセット
          </Button>
        </Empty>
      )}
    </>
  );
}
function CompanyCard({
  company,
  saved,
  assigned,
  route,
  onSave,
  onSelect,
}: {
  company: Company;
  saved: boolean;
  assigned: boolean;
  route: RouteState;
  onSave: () => Promise<void>;
  onSelect: () => void;
}) {
  const href = routeHref({ ...route, company: company.id });
  return (
    <article className="company-card">
      <div className="company-card-top">
        <span className="session-badge">
          {sessionLabel(company.session)}の部{" "}
          {assigned && <span className="assignment-badge">指定</span>}
        </span>
        <FavoriteButton company={company} saved={saved} onToggle={onSave} />
      </div>
      <div className="company-card-main">
        <h2>
          <span className="company-name-link">
            <TextLink
              href={href}
              onClick={(event) => intercept(event, onSelect)}
            >
              {company.name}
            </TextLink>
          </span>
        </h2>
        <div className="industry-tags">
          {company.industries.map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
      </div>
      <div className="company-card-bottom">
        <span>
          ブース <b>{company.booth}</b>
        </span>
        <TextLink
          href={href}
          icon={<Icon name="arrow" />}
          iconPosition="end"
          onClick={(event) => intercept(event, onSelect)}
        >
          詳細を見る
        </TextLink>
      </div>
    </article>
  );
}
function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
function CompanyDialog({
  company,
  error,
  saved,
  assigned,
  route,
  onSave,
  onClose,
  onMap,
  data,
  savedCompanyIds,
  assignedCompanyIds,
  onSelect,
  onExpired,
}: {
  company: Company;
  error: string;
  saved: boolean;
  assigned: boolean;
  route: RouteState;
  onSave: () => Promise<void>;
  onClose: () => void;
  onMap: () => void;
  data: Guidance;
  savedCompanyIds: Set<string>;
  assignedCompanyIds: Set<string>;
  onSelect: (company: Company) => void;
  onExpired: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mapOpen, setMapOpen] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const mapHref = routeHref({
    ...route,
    view: "map",
    company: "",
    focus: company.id,
    session: company.session,
    sessionExplicit: true,
    q: "",
    industries: [],
    saved: false,
    assigned: false,
  });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Native Escape dismissal is handled by onCancel; this click handler only dismisses the backdrop.
    <dialog
      ref={ref}
      className="company-dialog"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby="company-dialog-title"
    >
      <div className="dialog-inner">
        <CompanyDetailContent
          company={company}
          saved={saved}
          assigned={assigned}
          onSave={onSave}
          titleId="company-dialog-title"
          notification={error ? <Message error>{error}</Message> : undefined}
        />
        <details
          className="company-map-accordion"
          onToggle={(event) => setMapOpen(event.currentTarget.open)}
        >
          <summary>
            <Icon name="map" />
            会場マップ
            <Icon name="plus" size={16} />
          </summary>
          {mapOpen && (
            <div className="company-map-content">
              <VenueMap
                mode="embedded"
                documents={data.documents}
                companies={data.companies}
                session={company.session}
                selectedCompanyId={company.id}
                savedCompanyIds={savedCompanyIds}
                assignedCompanyIds={assignedCompanyIds}
                onSelectCompany={onSelect}
                onSessionChange={() => {}}
                onExpired={onExpired}
              />
              <TextLink
                href={mapHref}
                icon={<Icon name="external" />}
                onClick={(event) => intercept(event, onMap)}
              >
                マップページを開く
              </TextLink>
            </div>
          )}
        </details>
        <div className="company-dialog-actions">
          <Button variant="neutral" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </dialog>
  );
}
function Schedule({
  data,
  assignment,
  route,
  onSelect,
  onInformation,
  eventTime,
}: {
  data: Guidance;
  assignment?: Assignment;
  route: RouteState;
  onSelect: (company: Company) => void;
  onInformation: () => void;
  eventTime: EventTimeState;
}) {
  const nextSlot = data.schedule.find(
    (slot) => slot.id === eventTime.nextSlotId,
  );
  return (
    <>
      <div className="view-heading">
        <h1>スケジュール</h1>
        <TextLink
          href={routeHref({ ...route, view: "info", company: "" })}
          icon={<Icon name="info" />}
          onClick={(event) => intercept(event, onInformation)}
        >
          配布資料の案内
        </TextLink>
      </div>
      {eventTime.isEventDay && (
        <div
          className="schedule-live-status"
          role="status"
          aria-label="現在のスケジュール"
        >
          <span>
            現在時刻 <time>{eventTime.timeLabel}</time>
          </span>
          {eventTime.currentSlotId && (
            <strong>
              {
                data.schedule.find(
                  (slot) => slot.id === eventTime.currentSlotId,
                )?.title
              }
            </strong>
          )}
          {!eventTime.currentSlotId && nextSlot && (
            <span>次は {timeLabel(nextSlot.start)}</span>
          )}
          {eventTime.phase === "ended" && (
            <span>本日のスケジュールは終了しました</span>
          )}
        </div>
      )}
      <section className="timeline" aria-label="ガイダンススケジュール">
        {data.schedule.map((slot) => {
          const visit = assignment?.visits.find(
              (item) => item.term === slot.term,
            ),
            company = data.companies.find(
              (item) => item.id === visit?.company_id,
            );
          return (
            <article
              key={slot.id}
              className={`timeline-item ${slot.term ? "is-term" : ""}`}
              aria-current={
                eventTime.currentSlotId === slot.id ? "time" : undefined
              }
              data-state={
                eventTime.currentSlotId === slot.id
                  ? "current"
                  : eventTime.endedSlotIds.includes(slot.id)
                    ? "ended"
                    : eventTime.nextSlotId === slot.id
                      ? "next"
                      : undefined
              }
            >
              <div className="timeline-time">
                <b>{timeLabel(slot.start)}</b>
                <span>{timeLabel(slot.end)}</span>
              </div>
              <div className="timeline-track">
                <span />
              </div>
              <div className="timeline-content">
                <div>
                  <h2>{slot.title}</h2>
                  {eventTime.currentSlotId === slot.id && (
                    <span className="schedule-current-badge">現在</span>
                  )}
                  {eventTime.nextSlotId === slot.id && (
                    <span className="schedule-next-badge">次</span>
                  )}
                  {eventTime.endedSlotIds.includes(slot.id) && (
                    <span className="sr-only">終了</span>
                  )}
                  {slot.term && (
                    <span
                      className={`term-badge ${slot.required_grades.includes(4) ? "required" : ""}`}
                    >
                      {slot.required_grades.includes(4)
                        ? "指定企業"
                        : "自由見学"}
                    </span>
                  )}
                </div>
                {company && (
                  <span className="company-name-link">
                    <TextLink
                      href={routeHref({ ...route, company: company.id })}
                      onClick={(event) =>
                        intercept(event, () => onSelect(company))
                      }
                    >
                      {company.name} · ブース{company.booth}
                    </TextLink>
                  </span>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </>
  );
}

function Information({
  data,
  onExpired,
  scope,
}: {
  data: Guidance;
  onExpired: () => void;
  scope: string;
}) {
  const { offline } = useOffline();
  const { error, opening, openDocument } = useDocumentNavigation(
    onExpired,
    scope,
  );
  const documents = data.documents.filter(
    (item) => item.mime_type === "application/pdf",
  );
  return (
    <>
      <div className="view-heading">
        <h1>配布資料の案内</h1>
      </div>
      {error && <Message error>{error}</Message>}
      {documents.length > 0 && (
        <section className="information-documents" aria-label="PDF資料">
          {documents.map((item) => (
            <Button
              key={item.id}
              variant="outlined"
              disabled={offline || opening}
              onClick={() => void openDocument(item.id)}
            >
              {item.title}
              <Icon name="document" size={16} />
            </Button>
          ))}
        </section>
      )}
      {(data.notice_sections?.length || data.notices.length) > 0 ? (
        <div className="notice-sections">
          {data.notice_sections?.length
            ? data.notice_sections.map((section) => (
                <section
                  key={section.id}
                  aria-labelledby={`notice-${section.id}`}
                >
                  <h2 id={`notice-${section.id}`}>{section.title}</h2>
                  {withContentKeys(section.blocks, (block) =>
                    block.type === "paragraph"
                      ? block.text
                      : JSON.stringify(block.items),
                  ).map(({ item: block, key }) =>
                    block.type === "paragraph" ? (
                      <p key={key}>{block.text}</p>
                    ) : (
                      <ul key={key}>
                        {withContentKeys(block.items, (item) => item).map(
                          ({ item, key: itemKey }) => (
                            <li key={itemKey}>{item}</li>
                          ),
                        )}
                      </ul>
                    ),
                  )}
                </section>
              ))
            : withContentKeys(data.notices, (notice) => notice).map(
                ({ item: notice, key }) => <p key={key}>{notice}</p>,
              )}
        </div>
      ) : (
        <Empty title="配布資料の案内はありません" />
      )}
    </>
  );
}
function Plan({
  data,
  saved,
  retainedFavoriteIDs,
  assignment,
  assignedIDs,
  rosterNumber,
  route,
  onSave,
  onSelect,
  onConfigure,
  onFind,
}: {
  data: Guidance;
  saved: Set<string>;
  retainedFavoriteIDs: Set<string>;
  assignment?: Assignment;
  assignedIDs: Set<string>;
  rosterNumber: number | null;
  route: RouteState;
  onSave: (company: Company) => Promise<void>;
  onSelect: (company: Company) => void;
  onConfigure: () => void;
  onFind: () => void;
}) {
  const { offline } = useOffline();
  const companies = data.companies.filter((company) =>
    retainedFavoriteIDs.has(company.id),
  );
  const savedCount = data.companies.filter((company) =>
    saved.has(company.id),
  ).length;
  return (
    <>
      <div className="view-heading">
        <h1>気になる</h1>
        <TextButton
          disabled={offline}
          onClick={onConfigure}
          aria-label={
            rosterNumber === null ? "名簿番号を設定" : "名簿番号を変更"
          }
        >
          {rosterNumber === null ? "名簿番号を設定" : `Ec4 · ${rosterNumber}番`}
        </TextButton>
      </div>
      <section className="favorites-panel" aria-labelledby="favorites-title">
        <div className="section-heading">
          <h2 id="favorites-title">
            気になる <span>{savedCount}</span>
          </h2>
        </div>
        {companies.length ? (
          <IncrementalCompanyList companies={companies} resetKey="favorites">
            {(company) => (
              <CompanyCard
                key={company.id}
                company={company}
                saved={saved.has(company.id)}
                assigned={assignedIDs.has(company.id)}
                route={route}
                onSave={() => onSave(company)}
                onSelect={() => onSelect(company)}
              />
            )}
          </IncrementalCompanyList>
        ) : (
          <Empty title="まだ追加されていません">
            <Button variant="outlined" onClick={onFind}>
              探す
            </Button>
          </Empty>
        )}
      </section>
      <div className="section-heading">
        <h2 id="favorites-assigned-heading">指定企業</h2>
      </div>
      <section
        className="assigned-companies"
        aria-labelledby="favorites-assigned-heading"
      >
        {assignment ? (
          <div className="assignment-visits">
            {assignment.visits.map((visit) => {
              const company = data.companies.find(
                  (item) => item.id === visit.company_id,
                ),
                slot = data.schedule.find((item) => item.term === visit.term);
              return company ? (
                <div className="assignment-visit" key={visit.term}>
                  <span>
                    ターム {visit.term}
                    <small>{slot ? timeLabel(slot.start) : ""}</small>
                  </span>
                  <span className="company-name-link">
                    <TextLink
                      href={routeHref({ ...route, company: company.id })}
                      onClick={(event) =>
                        intercept(event, () => onSelect(company))
                      }
                    >
                      {company.name}
                    </TextLink>
                  </span>
                  <span className="assignment-booth">
                    ブース {company.booth}
                  </span>
                </div>
              ) : null;
            })}
          </div>
        ) : rosterNumber === null ? (
          <TextButton disabled={offline} onClick={onConfigure}>
            名簿番号を設定
          </TextButton>
        ) : (
          <Message>
            指定企業が見つかりません。名簿番号を確認してください。
          </Message>
        )}
      </section>
    </>
  );
}
