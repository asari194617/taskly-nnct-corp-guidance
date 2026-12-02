"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import {
  focusedMapRoute,
  routeHref,
  type RouteState,
  type View,
} from "../lib/route-state";
import VenueMap from "./venue-map";
import HeaderActions from "./header-actions";
import HomeDashboard from "./home-dashboard";
import FirstVisitTour from "./first-visit-tour";
import GuestIntroduction from "./guest-introduction";
import LoginDialog from "./login-dialog";
import { useEventTime } from "./use-event-time";
import { OfflineProvider } from "./offline-context";
import { FavoritePendingProvider, MapCompanyPanel } from "./company-details";
import CompanyDialog from "./company-dialog";
import CompanySearchView from "./company-search-view";
import FavoritesView from "./favorites-view";
import { Message } from "./guidance-feedback";
import InformationView from "./information-view";
import RosterDialog from "./roster-dialog";
import ScheduleView from "./schedule-view";
import { GuidanceBrand, GuidanceNavigation } from "./guidance-navigation";
import { useGuidanceRoute } from "./use-guidance-route";
import { useGuidanceSession } from "./use-guidance-session";

export default function GuidanceApp({
  initialView = "home",
}: {
  initialView?: View;
}) {
  const {
    route,
    getCurrentRoute,
    changeRoute,
    navigateToView,
    findCompanies,
    openCompany,
    closeCompany,
  } = useGuidanceRoute(initialView);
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
                        onClick={() => void startLogin(getCurrentRoute())}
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
                  onConfigure={configureRoster}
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
                  onConfigure={configureRoster}
                  onFind={findCompanies}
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
            <GuidanceNavigation
              mobile
              route={route}
              savedCount={saved.size}
              onNavigate={navigate}
            />
          </>
        )}
        {!ready && status === "signed-out" && (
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
