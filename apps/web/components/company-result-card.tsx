import { routeHref, type RouteState } from "../lib/route-state";
import type { Company } from "../lib/types";
import CompanyCardView from "./company-card";
import { FavoriteButton } from "./company-details";

export default function CompanyResultCard({
  company,
  saved,
  assigned,
  route,
  onSave,
  onSelect,
}: {
  company: Company;
  saved: boolean;
  assigned: boolean;
  route: RouteState;
  onSave: () => Promise<void>;
  onSelect: () => void;
}) {
  return (
    <CompanyCardView
      company={company}
      assigned={assigned}
      favorite={
        <FavoriteButton company={company} saved={saved} onToggle={onSave} />
      }
      href={routeHref({ ...route, company: company.id })}
      onSelect={onSelect}
    />
  );
}
