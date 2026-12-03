import { TextLink } from "@openameba/spindle-ui/TextLink";
import { interceptLink } from "../lib/intercept-link";
import { routeHref, type RouteState, type View } from "../lib/route-state";
import { Icon, type IconName } from "./icons";

const navigation: { id: View; title: string; short: string; icon: IconName }[] =
  [
    { id: "home", title: "ホーム", short: "ホーム", icon: "home" },
    { id: "search", title: "探す", short: "探す", icon: "search" },
    { id: "schedule", title: "スケジュール", short: "予定", icon: "calendar" },
    { id: "map", title: "会場マップ", short: "マップ", icon: "map" },
    {
      id: "plan",
      title: "気になる",
      short: "気になる",
      icon: "bookmark",
    },
  ];
export function GuidanceBrand({
  homeHref,
  onHome,
}: {
  homeHref: string;
  onHome: () => void;
}) {
  return (
    <a
      className="brand"
      href={homeHref}
      onClick={(event) => interceptLink(event, onHome)}
      aria-label="Taskly 企業ガイダンス ホーム"
    >
      {/* biome-ignore lint/performance/noImgElement: The fixed SVG logo is served unchanged from R2; this static export has no image optimization server. */}
      <img
        className="brand-logo"
        src="/taskly-logo.svg"
        width={558}
        height={160}
        alt="Taskly"
      />
      <span className="brand-caption">企業ガイダンス</span>
    </a>
  );
}

export function guidancePageTitle(view: View) {
  const title =
    view === "info"
      ? "配布資料の案内"
      : navigation.find((item) => item.id === view)?.title || "ホーム";
  return `${title} | 企業ガイダンス | Taskly`;
}

export function GuidanceNavigation({
  mobile = false,
  route,
  savedCount,
  onNavigate,
}: {
  mobile?: boolean;
  route: RouteState;
  savedCount: number;
  onNavigate: (view: View) => void;
}) {
  return (
    <nav
      className={mobile ? "mobile-navigation" : "desktop-navigation"}
      aria-label={mobile ? "モバイルナビゲーション" : "メインナビゲーション"}
    >
      <ul>
        {navigation.map((item) => (
          <li
            key={item.id}
            data-current={route.view === item.id ? "true" : undefined}
          >
            <TextLink
              href={routeHref({ ...route, view: item.id, company: "" })}
              data-tour-target={item.id}
              variant={route.view === item.id ? undefined : "subtle"}
              icon={
                mobile ? (
                  <Icon
                    name={item.icon}
                    size={23}
                    filled={route.view === item.id}
                  />
                ) : undefined
              }
              aria-current={route.view === item.id ? "page" : undefined}
              onClick={(event) =>
                interceptLink(event, () => onNavigate(item.id))
              }
            >
              {mobile ? item.short : item.title}
              {item.id === "plan" && savedCount > 0 ? (
                <span
                  role="status"
                  className="saved-count"
                  aria-label={`気になる${savedCount}件`}
                >
                  {savedCount}
                </span>
              ) : null}
            </TextLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
