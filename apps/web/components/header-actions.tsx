"use client";

import { interceptLink } from "../lib/intercept-link";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import AccountMenu from "./account-menu";
import { Icon } from "./icons";

type Props = {
  name: string;
  rosterNumber: number | null;
  busy: boolean;
  currentView: string;
  onConfigure: () => void;
  onInformation: () => void;
  onLogout: () => void;
};

export default function HeaderActions({
  name,
  rosterNumber,
  busy,
  currentView,
  onConfigure,
  onInformation,
  onLogout,
}: Props) {
  return (
    <div className="header-actions">
      <TextLink
        href="/documents/"
        data-tour-target="info"
        variant={currentView === "info" ? undefined : "subtle"}
        aria-label="配布資料の案内"
        aria-current={currentView === "info" ? "page" : undefined}
        onClick={(event) => interceptLink(event, onInformation)}
      >
        <Icon name="document" size={22} />
      </TextLink>
      <AccountMenu
        name={name}
        rosterNumber={rosterNumber}
        busy={busy}
        onConfigure={onConfigure}
        onLogout={onLogout}
      />
    </div>
  );
}
