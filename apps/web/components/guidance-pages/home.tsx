"use client";

import { useGuidance } from "../guidance-context";
import HomeDashboard from "../home-dashboard";

export default function HomePage() {
  const {
    data,
    user,
    preferences,
    assignment,
    saved,
    effectiveRoute,
    eventTime,
    changeRoute,
    openCompany,
    toggleSave,
    configureRoster,
    expireSession,
  } = useGuidance();
  return (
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
  );
}
