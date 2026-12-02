"use client";

import { useGuidance } from "../guidance-context";
import ScheduleView from "../schedule-view";

export default function SchedulePage() {
  const { data, assignment, route, openCompany, navigateToView, eventTime } =
    useGuidance();
  return (
    <ScheduleView
      data={data}
      assignment={assignment}
      route={route}
      onSelect={openCompany}
      onInformation={() => navigateToView("info")}
      eventTime={eventTime}
    />
  );
}
