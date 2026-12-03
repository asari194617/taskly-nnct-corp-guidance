"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import {
  focusedMapRoute,
  routeHref,
  type RouteState,
  type View,
} from "../lib/route-state";
import HeaderActions from "./header-actions";
import FirstVisitTour from "./first-visit-tour";
import { GuidanceWelcome } from "./guest-introduction";
import LoginDialog from "./login-dialog";
import { useEventTime } from "./use-event-time";
import OfflineAvailability from "./offline-availability";
import { OfflineProvider } from "./offline-context";
import { FavoritePendingProvider } from "./company-details";
import { GuidanceContext } from "./guidance-context";
import type { Company } from "../lib/types";
import CompanyDialog from "./company-dialog";
import { Message } from "./guidance-feedback";
import RosterDialog from "./roster-dialog";
import { GuidanceBrand, GuidanceNavigation } from "./guidance-navigation";
import { useGuidanceRoute } from "./use-guidance-route";
import { useGuidanceSession } from "./use-guidance-session";

export default function GuidanceLayout({ children }: { children: ReactNode }) {
  const {
    route,
    pageIsCurrent,
    getCurrentRoute,
    changeRoute,
    navigateToView,
    findCompanies,
    openCompany,
    closeCompany,
  } = useGuidanceRoute();
  const {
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
    closeRoster,
    reloadAfterRosterChange,
  } = useGuidanceSession();
  const { saved, retained: retainedFavoriteIDs } = bookmarkState;
  const eventTime = useEventTime(data?.event.date, data?.schedule);
  const [loginRoute, setLoginRoute] = useState<RouteState | null>(null);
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
  function selectMapCompany(company: Company) {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body)
      mapReturnFocus.current = active;
    panelKeyboardFocus.current = mapInteraction.current === "keyboard";
    openCompany(company);
  }
  function requireLogin(view: View = "search") {
    setLoginRoute({ ...getCurrentRoute(), view, company: "" });
  }
  function navigate(view: View) {
    if (status !== "ready") {
      requireLogin(view);
      return;
    }
    navigateToView(view);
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
            <GuidanceBrand
              homeHref={routeHref({ ...route, view: "home", company: "" })}
              onHome={() => navigateToView("home")}
            />
          </div>
          {(ready || status === "signed-out") && (
            <GuidanceNavigation
              route={route}
              savedCount={saved.size}
              onNavigate={navigate}
            />
          )}
          <div className="header-right">
            {ready && (
              <HeaderActions
                name={user.name}
                rosterNumber={preferences.roster_number}
                busy={busy}
                currentView={route.view}
                onConfigure={configureRoster}
                onInformation={() => navigateToView("info")}
                onLogout={() => void logout()}
              />
            )}
          </div>
        </header>
        {ready && (
          <OfflineAvailability
            offline={offline}
            preparation={offlinePreparation}
            shellReady={shellReady}
            savedAt={offlineSavedAt}
          />
        )}
        {!ready ? (
          <GuidanceWelcome
            status={status}
            error={error}
            loginDisabled={busy || offline}
            onRequireLogin={() => requireLogin()}
            onLogin={() => void startLogin(getCurrentRoute())}
            onRetry={() => void load()}
          />
        ) : (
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
            <GuidanceContext.Provider
              value={{
                data,
                user,
                preferences,
                assignment,
                saved,
                retainedFavoriteIDs,
                assignedIDs,
                route,
                effectiveRoute,
                eventTime,
                selected,
                settingNumber,
                firstVisitTourActive,
                panelKeyboardFocus,
                error,
                changeRoute,
                navigateToView,
                openCompany,
                closeCompany,
                selectMapCompany,
                returnMapFocus,
                findCompanies,
                toggleSave,
                configureRoster,
                expireSession,
              }}
            >
              {pageIsCurrent && children}
            </GuidanceContext.Provider>
          </main>
        )}
        {(ready || status === "signed-out") && (
          <GuidanceNavigation
            mobile
            route={route}
            savedCount={saved.size}
            onNavigate={navigate}
          />
        )}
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
            onClose={closeRoster}
            onExpired={expireSession}
            onSaved={reloadAfterRosterChange}
          />
        )}
        {ready && selected && !settingNumber && route.view !== "map" && (
          <CompanyDialog
            company={selected}
            error={error}
            saved={saved.has(selected.id)}
            assigned={assignedIDs.has(selected.id)}
            onSave={() => toggleSave(selected)}
            onClose={closeCompany}
            onMap={() => changeRoute(focusedMapRoute(selected))}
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
