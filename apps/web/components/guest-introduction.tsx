import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import "./guest-introduction.css";

const features: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "search",
    title: "企業を探して保存",
    description: "企業名や業種で検索して、気になる企業を保存できます。",
  },
  {
    icon: "calendar",
    title: "指定ブースと見学予定",
    description:
      "名簿番号に合わせた指定企業と、当日のスケジュールを確認できます。",
  },
  {
    icon: "map",
    title: "会場マップで位置を確認",
    description: "ブースの位置を確認し、地図から企業の詳細を開けます。",
  },
  {
    icon: "check-circle",
    title: "見学・アンケートの記録",
    description: "見学やアンケートの完了を記録。やることはTasklyと同期します。",
  },
];

export default function GuestIntroduction({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className="welcome-content">
      <section className="welcome-overview" aria-labelledby="welcome-title">
        <p className="welcome-audience">長岡高専の学生向け</p>
        <h1 id="welcome-title">企業ガイダンス</h1>
        <p className="welcome-description">
          参加企業を調べて、指定ブースや当日の見学予定を確認できます。
        </p>
        {children}
      </section>
      <section
        className="welcome-features"
        aria-labelledby="welcome-features-title"
      >
        <h2 id="welcome-features-title">ログインするとできること</h2>
        <ul>
          {features.map(({ icon, title, description }) => (
            <li key={title}>
              <span className="welcome-feature-icon" aria-hidden="true">
                <Icon name={icon} size={24} />
              </span>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
