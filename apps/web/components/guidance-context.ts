import { createContext, useContext, type RefObject } from "react";
import type { EventTimeState } from "../lib/event-time";
import type { RouteState, View } from "../lib/route-state";
import type {
  Assignment,
  Company,
  Guidance,
  Preferences,
  User,
} from "../lib/types";

type GuidancePageState = {
  data: Guidance;
  user: User;
  preferences: Preferences;
  assignment: Assignment | undefined;
  saved: Set<string>;
  retainedFavoriteIDs: Set<string>;
  assignedIDs: Set<string>;
  route: RouteState;
  effectiveRoute: RouteState;
  eventTime: EventTimeState;
  selected: Company | undefined;
  settingNumber: boolean;
  firstVisitTourActive: boolean;
  panelKeyboardFocus: RefObject<boolean>;
  error: string;
  changeRoute: (patch: Partial<RouteState>, replace?: boolean) => void;
  navigateToView: (view: View) => void;
  openCompany: (company: Company) => void;
  closeCompany: () => void;
  selectMapCompany: (company: Company) => void;
  returnMapFocus: () => void;
  findCompanies: () => void;
  toggleSave: (company: Company) => Promise<void>;
  configureRoster: () => void;
  expireSession: () => void;
};

export const GuidanceContext = createContext<GuidancePageState | null>(null);

export function useGuidance() {
  const context = useContext(GuidanceContext);
  if (!context) throw new Error("Guidance pages require the guidance layout");
  return context;
}
