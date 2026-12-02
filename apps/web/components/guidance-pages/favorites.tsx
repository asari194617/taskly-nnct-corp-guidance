"use client";

import { useGuidance } from "../guidance-context";
import FavoritesView from "../favorites-view";

export default function FavoritesPage() {
  const {
    data,
    saved,
    retainedFavoriteIDs,
    assignment,
    assignedIDs,
    preferences,
    route,
    toggleSave,
    openCompany,
    configureRoster,
    findCompanies,
  } = useGuidance();
  return (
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
  );
}
