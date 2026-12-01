import type { MouseEvent, ReactNode } from "react";
import { TextLink } from "@openameba/spindle-ui/TextLink";
import type { PreviewCompany } from "../lib/types";
import { Icon } from "./icons";

export default function CompanyCardView({
  company,
  assigned = false,
  favorite,
  href,
  onSelect,
}: {
  company: PreviewCompany;
  assigned?: boolean;
  favorite: ReactNode;
  href: string;
  onSelect: () => void;
}) {
  const select = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    onSelect();
  };
  return (
    <article className="company-card">
      <div className="company-card-top">
        <span className="session-badge">
          {company.session === "AM" ? "午前" : "午後"}の部{" "}
          {assigned && <span className="assignment-badge">指定</span>}
        </span>
        {favorite}
      </div>
      <div className="company-card-main">
        <h2>
          <span className="company-name-link">
            <TextLink href={href} onClick={select}>
              {company.name}
            </TextLink>
          </span>
        </h2>
        <div className="industry-tags">
          {company.industries.map((value) => (
            <span key={value}>{value}</span>
          ))}
        </div>
      </div>
      <div className="company-card-bottom">
        <span>
          ブース <b>{company.booth}</b>
        </span>
        <TextLink
          href={href}
          icon={<Icon name="arrow" />}
          iconPosition="end"
          onClick={select}
        >
          詳細を見る
        </TextLink>
      </div>
    </article>
  );
}
