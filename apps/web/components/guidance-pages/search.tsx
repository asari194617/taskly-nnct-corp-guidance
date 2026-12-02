"use client";

import { useGuidance } from "../guidance-context";
import CompanySearchView from "../company-search-view";

export default function SearchPage() {
  const {
    data,
    saved,
    assignedIDs,
    effectiveRoute,
    changeRoute,
    toggleSave,
    openCompany,
  } = useGuidance();
  return (
    <CompanySearchView
      data={data}
      saved={saved}
      assignedIDs={assignedIDs}
      route={effectiveRoute}
      onRouteChange={changeRoute}
      onSave={toggleSave}
      onSelect={openCompany}
    />
  );
}
