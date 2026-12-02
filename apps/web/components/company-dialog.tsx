import { useEffect, useRef, useState } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import { interceptLink } from "../lib/intercept-link";
import { routeHref, type RouteState } from "../lib/route-state";
import type { Company, Guidance } from "../lib/types";
import { CompanyDetailContent } from "./company-details";
import { Message } from "./guidance-feedback";
import { Icon } from "./icons";
import VenueMap from "./venue-map";

export default function CompanyDialog({
  company,
  error,
  saved,
  assigned,
  route,
  onSave,
  onClose,
  onMap,
  data,
  savedCompanyIds,
  assignedCompanyIds,
  onSelect,
  onExpired,
}: {
  company: Company;
  error: string;
  saved: boolean;
  assigned: boolean;
  route: RouteState;
  onSave: () => Promise<void>;
  onClose: () => void;
  onMap: () => void;
  data: Guidance;
  savedCompanyIds: Set<string>;
  assignedCompanyIds: Set<string>;
  onSelect: (company: Company) => void;
  onExpired: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mapOpen, setMapOpen] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  const mapHref = routeHref({
    ...route,
    view: "map",
    company: "",
    focus: company.id,
    session: company.session,
    sessionExplicit: true,
    q: "",
    industries: [],
    saved: false,
    assigned: false,
  });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Native Escape dismissal is handled by onCancel; this click handler only dismisses the backdrop.
    <dialog
      ref={ref}
      className="company-dialog"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-labelledby="company-dialog-title"
    >
      <div className="dialog-inner">
        <CompanyDetailContent
          company={company}
          saved={saved}
          assigned={assigned}
          onSave={onSave}
          titleId="company-dialog-title"
          notification={error ? <Message error>{error}</Message> : undefined}
        />
        <details
          className="company-map-accordion"
          onToggle={(event) => setMapOpen(event.currentTarget.open)}
        >
          <summary>
            <Icon name="map" />
            会場マップ
            <Icon name="plus" size={16} />
          </summary>
          {mapOpen && (
            <div className="company-map-content">
              <VenueMap
                mode="embedded"
                documents={data.documents}
                companies={data.companies}
                session={company.session}
                selectedCompanyId={company.id}
                savedCompanyIds={savedCompanyIds}
                assignedCompanyIds={assignedCompanyIds}
                onSelectCompany={onSelect}
                onSessionChange={() => {}}
                onExpired={onExpired}
              />
              <TextLink
                href={mapHref}
                icon={<Icon name="external" />}
                onClick={(event) => interceptLink(event, onMap)}
              >
                マップページを開く
              </TextLink>
            </div>
          )}
        </details>
        <div className="company-dialog-actions">
          <Button variant="neutral" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </dialog>
  );
}
