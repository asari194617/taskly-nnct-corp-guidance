import { useMemo, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { Checkbox } from "@openameba/spindle-ui/Form/Checkbox";
import { SegmentedControl } from "@openameba/spindle-ui/SegmentedControl";
import { TextButton } from "@openameba/spindle-ui/TextButton";
import type { RouteState } from "../lib/route-state";
import type { Company, Guidance } from "../lib/types";
import CompanyResultCard from "./company-result-card";
import CompanySearchField from "./company-search-field";
import { EmptyState } from "./guidance-feedback";
import { Icon } from "./icons";
import IncrementalCompanyList from "./incremental-company-list";
import IndustryChips from "./industry-chips";

function normalized(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ja").replace(/\s+/g, "");
}

function IndustryFilter({
  options,
  selected,
  onChange,
}: {
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="industry-filter">
        <Button
          variant="outlined"
          layout="fullWidth"
          aria-expanded={open}
          aria-controls={open ? "company-industry-options" : undefined}
          onClick={() => setOpen((value) => !value)}
        >
          <span>業種{selected.length ? ` · ${selected.length}件` : ""}</span>
          <Icon name={open ? "minus" : "plus"} size={18} />
        </Button>
      </div>
      {open && (
        <div className="industry-options" id="company-industry-options">
          <IndustryChips
            options={options}
            selected={selected}
            onChange={onChange}
          />
          {selected.length > 0 && (
            <TextButton onClick={() => onChange([])}>業種を解除</TextButton>
          )}
        </div>
      )}
    </>
  );
}

export default function CompanySearchView({
  data,
  saved,
  assignedIDs,
  route,
  onRouteChange,
  onSave,
  onSelect,
}: {
  data: Guidance;
  saved: Set<string>;
  assignedIDs: Set<string>;
  route: RouteState;
  onRouteChange: (patch: Partial<RouteState>, replace?: boolean) => void;
  onSave: (company: Company) => Promise<void>;
  onSelect: (company: Company) => void;
}) {
  const industries = useMemo(
    () =>
      [
        ...new Set(data.companies.flatMap((company) => company.industries)),
      ].sort((a, b) => a.localeCompare(b, "ja")),
    [data],
  );
  const filtered = useMemo(
    () =>
      data.companies.filter(
        (company) =>
          (route.session === "all" || company.session === route.session) &&
          (!route.industries.length ||
            route.industries.some((industry) =>
              company.industries.includes(industry),
            )) &&
          (!route.saved || saved.has(company.id)) &&
          (!route.q.trim() ||
            normalized(
              `${company.name} ${company.booth} ${company.industries.join(" ")}`,
            ).includes(normalized(route.q))),
      ),
    [data, route, saved],
  );
  const ordered = useMemo(
    () => [...filtered].sort((a, b) => a.name.localeCompare(b.name, "ja")),
    [filtered],
  );
  const listKey = JSON.stringify([
    "search",
    route.q,
    route.session,
    [...route.industries].sort(),
    route.saved,
  ]);
  return (
    <>
      <div className="view-heading">
        <h1>探す</h1>
      </div>
      <section className="company-search" aria-label="企業の検索と絞り込み">
        <div className="search-row">
          <CompanySearchField
            value={route.q}
            onChange={(q) => onRouteChange({ q }, true)}
          />
          <IndustryFilter
            options={industries}
            selected={route.industries}
            onChange={(industries) => onRouteChange({ industries })}
          />
        </div>
        <div className="filter-row">
          <fieldset className="session-tabs">
            <legend>参加時間帯</legend>
            <SegmentedControl
              selectedId={route.session}
              options={[
                { id: "all", label: "すべて" },
                { id: "AM", label: "午前の部" },
                { id: "PM", label: "午後の部" },
              ]}
              onClick={(_, session) =>
                onRouteChange({ session: session as RouteState["session"] })
              }
            />
          </fieldset>
          <div className="saved-filter">
            <Checkbox
              checked={route.saved}
              onChange={(event) =>
                onRouteChange({ saved: event.target.checked })
              }
            >
              気になるのみ
            </Checkbox>
          </div>
        </div>
      </section>
      <div className="results-label" aria-live="polite">
        <span>
          <strong>{filtered.length}</strong> 社
        </span>
      </div>
      {filtered.length ? (
        <IncrementalCompanyList companies={ordered} resetKey={listKey}>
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
        <EmptyState title="条件に合う企業が見つかりません">
          <Button
            variant="outlined"
            onClick={() =>
              onRouteChange({
                q: "",
                session: "all",
                industries: [],
                saved: false,
              })
            }
          >
            条件をリセット
          </Button>
        </EmptyState>
      )}
    </>
  );
}
