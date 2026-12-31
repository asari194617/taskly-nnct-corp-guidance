"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@openameba/spindle-ui/Button";
import { SegmentedControl } from "@openameba/spindle-ui/SegmentedControl";
import { guidancePreview } from "../lib/api";
import type { PreviewCompany } from "../lib/types";
import CompanyCardView from "./company-card";
import { Message } from "./guidance-feedback";
import type { GuidanceStatus } from "./use-guidance-session";
import { Icon } from "./icons";
import "./guest-introduction.css";

export default function GuestIntroduction({
  children,
  enabled,
  onRequireLogin,
}: {
  children: ReactNode;
  enabled: boolean;
  onRequireLogin: () => void;
}) {
  const [companies, setCompanies] = useState<PreviewCompany[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
      setState("unavailable");
    }, 15_000);
    setState("loading");
    void guidancePreview(controller.signal)
      .then((preview) => {
        if (controller.signal.aborted) return;
        if (
          !Array.isArray(preview.companies) ||
          preview.companies.some(
            (company) =>
              !company ||
              typeof company.name !== "string" ||
              (company.session !== "AM" && company.session !== "PM") ||
              typeof company.booth !== "number" ||
              !Array.isArray(company.industries) ||
              company.industries.some(
                (industry) => typeof industry !== "string",
              ),
          )
        )
          throw new Error("Invalid preview");
        setCompanies(preview.companies.slice(0, 3));
        setState("ready");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("unavailable");
      })
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled]);
  return (
    <div className="welcome-content">
      <section className="welcome-overview" aria-labelledby="welcome-title">
        <p className="welcome-audience">長岡高専の学生向け</p>
        <h1 id="welcome-title">企業ガイダンス</h1>
        <p className="welcome-description">
          参加企業を調べて、指定ブースや当日の見学予定を確認できます。
        </p>
      </section>
      <section className="welcome-preview" aria-label="参加企業のプレビュー">
        <div className="welcome-preview-window">
          <div className="view-heading">
            <h2>参加企業のプレビュー</h2>
            <span>参加企業の一部を表示しています</span>
          </div>
          <div className="company-search">
            <div className="search-row">
              <Button
                variant="outlined"
                layout="fullWidth"
                icon={<Icon name="search" size={20} />}
                aria-haspopup="dialog"
                onClick={onRequireLogin}
              >
                ログインして検索
              </Button>
              <div className="industry-filter">
                <Button
                  variant="outlined"
                  layout="fullWidth"
                  onClick={onRequireLogin}
                >
                  業種
                  <Icon name="plus" size={18} />
                </Button>
              </div>
            </div>
            <fieldset className="session-tabs">
              <legend>参加時間帯</legend>
              <SegmentedControl
                selectedId="all"
                options={[
                  { id: "all", label: "すべて" },
                  { id: "AM", label: "午前の部" },
                  { id: "PM", label: "午後の部" },
                ]}
                onClick={onRequireLogin}
              />
            </fieldset>
          </div>
          {companies.length ? (
            <div className="company-grid welcome-company-grid">
              {companies.map((company) => (
                <CompanyCardView
                  key={`${company.name}:${company.session}:${company.booth}`}
                  company={company}
                  href="/search/"
                  onSelect={onRequireLogin}
                  favorite={
                    <Button
                      size="small"
                      variant="outlined"
                      icon={<Icon name="plus" size={18} />}
                      aria-pressed={false}
                      aria-label={`${company.name}を気になるに追加`}
                      onClick={onRequireLogin}
                    >
                      気になる
                    </Button>
                  }
                />
              ))}
            </div>
          ) : (
            <p className="welcome-preview-status">
              {state === "loading" && enabled
                ? "参加企業のプレビューを読み込んでいます"
                : "参加企業のプレビューは現在表示できません。"}
            </p>
          )}
          <div className="welcome-preview-continuation" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
        <div className="welcome-unlock">
          <h2>ログインしてすべての機能を使う</h2>
          <p>企業の検索・保存、指定企業、予定、会場マップを確認できます。</p>
          {children}
        </div>
      </section>
    </div>
  );
}

export function GuidanceWelcome({
  status,
  error,
  loginDisabled,
  onRequireLogin,
  onLogin,
  onRetry,
}: {
  status: GuidanceStatus;
  error: string;
  loginDisabled: boolean;
  onRequireLogin: () => void;
  onLogin: () => void;
  onRetry: () => void;
}) {
  return (
    <main id="main" className="welcome-main">
      <GuestIntroduction
        enabled={status === "signed-out"}
        onRequireLogin={onRequireLogin}
      >
        <div className="welcome-action">
          {status === "loading" ? (
            <div className="loading-line" role="status">
              <span className="spinner" />
              ログイン状態を確認しています
            </div>
          ) : (
            <>
              {error && <Message error>{error}</Message>}
              {status === "signed-out" ? (
                <Button size="large" disabled={loginDisabled} onClick={onLogin}>
                  学校のメールアドレスでログイン
                </Button>
              ) : (
                <Button size="large" onClick={onRetry}>
                  もう一度接続する
                </Button>
              )}
            </>
          )}
        </div>
      </GuestIntroduction>
    </main>
  );
}
