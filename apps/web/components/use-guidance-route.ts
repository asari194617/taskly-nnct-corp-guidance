import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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

export function useGuidanceRoute() {
  const pathname = usePathname() ?? "/";
  const router = useRouter();
  const pageView = readRoute("", pathname).view;
  const [route, setRoute] = useState(() => ({
    ...defaultRoute,
    view: pageView,
  }));
  const routeRef = useRef(route);

  const writeURL = useCallback(
    (href: string, replace: boolean) => {
      const target = new URL(href, window.location.origin);
      const currentView = readRoute("", window.location.pathname).view;
      if (readRoute("", target.pathname).view !== currentView) {
        if (replace) router.replace(href, { scroll: false });
        else router.push(href, { scroll: false });
        return false;
      }
      // Query-only changes keep the mounted page. Next restores its own
      // history flags from this fresh state.
      if (replace) window.history.replaceState({}, "", href);
      else window.history.pushState({}, "", href);
      return true;
    },
    [router],
  );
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
      if (
        href !== window.location.pathname + window.location.search &&
        !writeURL(href, replace)
      )
        return;
      routeRef.current = next;
      setRoute(next);
    },
    [writeURL],
  );
  const sync = useCallback(() => {
    const current = readRoute(window.location.search, window.location.pathname);
    // Cross-page navigation commits the route and its rendered page together.
    if (current.view !== pageView) return;
    routeRef.current = current;
    setRoute(current);
  }, [pageView]);
  useLayoutEffect(sync, [sync]);
  useEffect(() => {
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [sync]);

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
      writeURL(target, true);
    }
  }, [writeURL]);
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
    pageIsCurrent: route.view === pageView,
    getCurrentRoute: () => routeRef.current,
    changeRoute,
    openCompany,
    closeCompany,
    navigateToView,
    findCompanies,
  };
}
