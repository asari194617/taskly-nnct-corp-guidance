"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  defaultRoute,
  isAppPath,
  readRoute,
  routeHref,
} from "../lib/route-state";
import { guidancePageTitle } from "./guidance-navigation";

export default function DocumentMetadata({
  site,
  siteTitle,
}: {
  site: string;
  siteTitle: string;
}) {
  const pathname = usePathname() ?? "/";
  // Direct exports declare their canonical entry path. Client transitions
  // retain that document's metadata and update its visible title separately.
  const [entry] = useState(() => {
    const { view } = readRoute("", pathname);
    return {
      canonical: new URL(routeHref({ ...defaultRoute, view }), site).href,
      title: view === "home" ? siteTitle : guidancePageTitle(view),
      isGuidancePage: isAppPath(pathname),
    };
  });
  return (
    <>
      {entry.isGuidancePage && <title>{entry.title}</title>}
      <link rel="canonical" href={entry.canonical} />
    </>
  );
}
