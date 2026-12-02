"use client";

import { useGuidance } from "../guidance-context";
import InformationView from "../information-view";

export default function DocumentsPage() {
  const { data, user, preferences, expireSession } = useGuidance();
  return (
    <InformationView
      data={data}
      onExpired={expireSession}
      scope={`${user.sub}:${preferences.department}:${preferences.grade}:${preferences.roster_number}`}
    />
  );
}
