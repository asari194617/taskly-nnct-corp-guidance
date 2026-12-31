import { useState } from "react";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import { formatScheduleTime, type EventTimeState } from "../lib/event-time";
import { interceptLink } from "../lib/intercept-link";
import { routeHref, type RouteState } from "../lib/route-state";
import type { Assignment, Company, Guidance } from "../lib/types";
import { Icon } from "./icons";

export default function ScheduleView({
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
  const [showClock, setShowClock] = useState(true);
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
          onClick={(event) => interceptLink(event, onInformation)}
        >
          配布資料の案内
        </TextLink>
      </div>
      {eventTime.isEventDay && (
        <div className="schedule-live-status">
          <div role="status" aria-label="現在のスケジュール">
            {showClock && (
              <span>
                現在時刻 <time>{eventTime.timeLabel}</time>
              </span>
            )}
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
              <span>次は {formatScheduleTime(nextSlot.start)}</span>
            )}
            {eventTime.phase === "ended" && (
              <span>本日のスケジュールは終了しました</span>
            )}
          </div>
          <TextButton onClick={() => setShowClock((visible) => !visible)}>
            {showClock ? "現在時刻を隠す" : "現在時刻を表示"}
          </TextButton>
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
                <b>{formatScheduleTime(slot.start)}</b>
                <span>{formatScheduleTime(slot.end)}</span>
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
                        interceptLink(event, () => onSelect(company))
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
