import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultRoute,
  isAppPath,
  readRoute,
  routeHref,
  type RouteState,
  type View,
} from "../lib/route-state";
import type { Company } from "../lib/types";
import { guidancePageTitle } from "./guidance-navigation";

const returnKey = "guidance-return-route";

export function rememberLoginRoute(target: RouteState) {
  try {
    window.sessionStorage.setItem(returnKey, routeHref(target));
  } catch {}
}

export function useGuidanceRoute(initialView: View) {
  const [route, setRoute] = useState<RouteState>({
    ...defaultRoute,
    view: initialView,
  });
  const routeRef = useRef(route);
  const changeRoute = useCallback(
    (patch: Partial<RouteState>, replace = false) => {
      const next = {
        ...routeRef.current,
        ...patch,
        ...(patch.session !== undefined && patch.sessionExplicit === undefined
          ? { sessionExplicit: true }
          : {}),
      };
      const href = routeHref(next);
      if (href !== window.location.pathname + window.location.search) {
        // Fresh state lets Next synchronize its canonical URL before copying
        // its internal history flags; reusing history.state bypasses that sync.
        if (replace) window.history.replaceState({}, "", href);
        else window.history.pushState({}, "", href);
      }
      routeRef.current = next;
      setRoute(next);
    },
    [],
  );
  useEffect(() => {
    let target =
      routeHref(readRoute(window.location.search, window.location.pathname)) +
      window.location.hash;
    try {
      const intent = window.sessionStorage.getItem(returnKey);
      window.sessionStorage.removeItem(returnKey);
      if (
        window.location.pathname === "/" &&
        !window.location.search &&
        intent
      ) {
        const intended = new URL(intent, window.location.origin);
        if (
          intended.origin === window.location.origin &&
          isAppPath(intended.pathname)
        ) {
          target =
            routeHref(readRoute(intended.search, intended.pathname)) +
            intended.hash;
        }
      }
    } catch {
      /* Browsing still works when session storage is unavailable. */
    }
    if (
      target !==
      window.location.pathname + window.location.search + window.location.hash
    ) {
      window.history.replaceState({}, "", target);
    }
    const sync = () => {
      const current = readRoute(
        window.location.search,
        window.location.pathname,
      );
      routeRef.current = current;
      setRoute(current);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    document.title = guidancePageTitle(route.view);
  }, [route.view]);
  function openCompany(company: Company) {
    changeRoute(
      routeRef.current.view === "map"
        ? { company: company.id, focus: company.id, session: company.session }
        : { company: company.id },
    );
  }
  function closeCompany() {
    changeRoute({ company: "" }, true);
  }

  function navigateToView(view: View) {
    changeRoute({ view, company: "" });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function findCompanies() {
    changeRoute({
      ...defaultRoute,
      view: "search",
      session: routeRef.current.session,
      sessionExplicit: routeRef.current.sessionExplicit,
    });
    window.scrollTo({ top: 0, behavior: "instant" });
  }

  return {
    route,
    getCurrentRoute: () => routeRef.current,
    changeRoute,
    openCompany,
    closeCompany,
    navigateToView,
    findCompanies,
  };
}
