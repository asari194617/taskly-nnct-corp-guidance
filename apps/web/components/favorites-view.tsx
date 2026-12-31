import { Button } from "@openameba/spindle-ui/Button";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import { formatScheduleTime } from "../lib/event-time";
import { interceptLink } from "../lib/intercept-link";
import { routeHref, type RouteState } from "../lib/route-state";
import type { Assignment, Company, Guidance } from "../lib/types";
import CompanyResultCard from "./company-result-card";
import { EmptyState, Message } from "./guidance-feedback";
import IncrementalCompanyList from "./incremental-company-list";
import { useOffline } from "./offline-context";

export default function FavoritesView({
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
        <TextButton disabled={offline} onClick={onConfigure}>
          {rosterNumber === null ? (
            "名簿番号を設定"
          ) : (
            <>
              Ec4 · {rosterNumber}番
              <span className="sr-only"> 名簿番号を変更</span>
            </>
          )}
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
              <CompanyResultCard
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
          <EmptyState title="まだ追加されていません">
            <Button variant="outlined" onClick={onFind}>
              探す
            </Button>
          </EmptyState>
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
                    <small>{slot ? formatScheduleTime(slot.start) : ""}</small>
                  </span>
                  <span className="company-name-link">
                    <TextLink
                      href={routeHref({ ...route, company: company.id })}
                      onClick={(event) =>
                        interceptLink(event, () => onSelect(company))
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
