"use client";

import { useGuidance } from "../guidance-context";
import { MapCompanyPanel } from "../company-details";
import { Message } from "../guidance-feedback";
import VenueMap from "../venue-map";

export default function MapPage() {
  const {
    data,
    route,
    effectiveRoute,
    settingNumber,
    selected,
    firstVisitTourActive,
    saved,
    assignedIDs,
    toggleSave,
    error,
    panelKeyboardFocus,
    closeCompany,
    returnMapFocus,
    changeRoute,
    selectMapCompany,
    expireSession,
  } = useGuidance();
  return (
    <VenueMap
      documents={data.documents}
      companies={data.companies}
      session={effectiveRoute.session === "PM" ? "PM" : "AM"}
      selectedCompanyId={route.company || route.focus}
      search={route.q}
      industries={route.industries}
      mode="fullscreen"
      boothTourEnabled={!settingNumber && !selected && !firstVisitTourActive}
      detailPanelOpen={Boolean(selected && !settingNumber)}
      detailPanel={
        selected && !settingNumber ? (
          <MapCompanyPanel
            company={selected}
            saved={saved.has(selected.id)}
            assigned={assignedIDs.has(selected.id)}
            onSave={() => toggleSave(selected)}
            notification={error ? <Message error>{error}</Message> : undefined}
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
          typeof patch.q === "string" && Object.keys(patch).length === 1,
        )
      }
      savedCompanyIds={saved}
      assignedCompanyIds={assignedIDs}
      onSelectCompany={selectMapCompany}
      onSessionChange={(session) =>
        changeRoute({ session, company: "", focus: "" })
      }
      onExpired={expireSession}
    />
  );
}
