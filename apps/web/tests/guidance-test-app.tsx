import { useSyncExternalStore } from "react";
import { vi } from "vitest";
import HomePage from "../app/(guidance)/page";
import DocumentsPage from "../app/(guidance)/documents/page";
import FavoritesPage from "../app/(guidance)/favorites/page";
import MapPage from "../app/(guidance)/map/page";
import SchedulePage from "../app/(guidance)/schedule/page";
import SearchPage from "../app/(guidance)/search/page";
import GuidanceLayout from "../components/guidance-layout";
import { readRoute } from "../lib/route-state";

const navigationEvents = ["popstate", "test:next-navigation"];

function subscribe(listener: () => void) {
  for (const event of navigationEvents)
    window.addEventListener(event, listener);
  return () => {
    for (const event of navigationEvents)
      window.removeEventListener(event, listener);
  };
}

function useTestPathname() {
  return useSyncExternalStore(subscribe, () => window.location.pathname);
}

vi.mock("next/navigation", () => {
  const router = {
    push(href: string) {
      window.history.pushState({}, "", href);
      window.dispatchEvent(new Event("test:next-navigation"));
    },
    replace(href: string) {
      window.history.replaceState({}, "", href);
      window.dispatchEvent(new Event("test:next-navigation"));
    },
  };
  return { useRouter: () => router, usePathname: useTestPathname };
});

const pages = {
  home: HomePage,
  search: SearchPage,
  schedule: SchedulePage,
  map: MapPage,
  plan: FavoritesPage,
  info: DocumentsPage,
};

export default function GuidanceTestApp() {
  const pathname = useTestPathname();
  const Page = pages[readRoute("", pathname).view];
  return (
    <GuidanceLayout>
      <Page />
    </GuidanceLayout>
  );
}
