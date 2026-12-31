import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import GuestIntroduction from "../components/guest-introduction";
import GuidanceTestApp from "./guidance-test-app";
import { fixture } from "./fixtures";

const publicCompany = {
  name: "公開サンプル企業",
  session: "AM",
  booth: 1,
  industries: ["製造業"],
};
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  sessionStorage.clear();
  localStorage.clear();
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    return path === "/api/preview"
      ? json({ companies: [publicCompany] })
      : json({}, 401);
  });
  vi.stubGlobal("fetch", fetchMock);
});
async function guest() {
  const mounted = render(<GuidanceTestApp />);
  await screen.findByRole("heading", { name: publicCompany.name });
  return mounted;
}
function dialog() {
  return screen.getByRole("dialog", { name: "ログインしてすべての機能を使う" });
}

describe("public company preview", () => {
  it("uses only the anonymous endpoint after checking the session", async () => {
    await guest();
    expect(
      fetchMock.mock.calls.map(([url]) => new URL(String(url)).pathname),
    ).toEqual(["/api/me", "/api/preview"]);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ credentials: "omit" });
  });
  it("does not fetch a preview before the guest identity is known", () => {
    render(
      <GuestIntroduction enabled={false} onRequireLogin={vi.fn()}>
        <button type="button">ログイン</button>
      </GuestIntroduction>,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("keeps the faded continuation decorative without hidden controls", async () => {
    const { container } = await guest();
    const continuation = container.querySelector(
      ".welcome-preview-continuation",
    );
    expect(continuation).toHaveAttribute("aria-hidden", "true");
    expect(
      continuation?.querySelector("a, button, input, [tabindex]"),
    ).toBeNull();
    expect(continuation?.querySelector("article")).toBeNull();
  });
  it("caps the visible sample without creating private company data", async () => {
    fetchMock.mockResolvedValue(
      json({
        companies: Array.from({ length: 5 }, (_, i) => ({
          ...publicCompany,
          name: `公開サンプル${i}`,
        })),
      }),
    );
    render(
      <GuestIntroduction enabled onRequireLogin={vi.fn()}>
        <button type="button">ログイン</button>
      </GuestIntroduction>,
    );
    await screen.findByRole("heading", { name: "公開サンプル0" });
    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.queryByText("公開サンプル3")).not.toBeInTheDocument();
  });
  it.each(["failure", "empty", "offline"])(
    "retains the login path for %s",
    async (state) => {
      if (state === "offline")
        fetchMock.mockRejectedValue(new TypeError("offline"));
      else
        fetchMock.mockResolvedValue(
          state === "empty" ? json({ companies: [] }) : json({}, 503),
        );
      const onRequireLogin = vi.fn();
      render(
        <GuestIntroduction enabled onRequireLogin={onRequireLogin}>
          <button type="button">ログイン</button>
        </GuestIntroduction>,
      );
      await screen.findByText("参加企業のプレビューは現在表示できません。");
      expect(screen.getByRole("button", { name: "ログイン" })).toBeEnabled();
      await userEvent.click(screen.getByRole("button", { name: "業種" }));
      expect(onRequireLogin).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    {},
    { companies: [null] },
    { companies: [{ ...publicCompany, industries: [42] }] },
  ])(
    "keeps login available when the response shape is malformed",
    async (payload) => {
      fetchMock.mockResolvedValue(json(payload));
      render(
        <GuestIntroduction enabled onRequireLogin={vi.fn()}>
          <button type="button">ログイン</button>
        </GuestIntroduction>,
      );
      await screen.findByText("参加企業のプレビューは現在表示できません。");
      expect(screen.getByRole("button", { name: "ログイン" })).toBeEnabled();
    },
  );
  it("replaces a stalled preview with an unavailable message and aborts it", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(() => new Promise(() => {}));
    const mounted = render(
      <GuestIntroduction enabled onRequireLogin={vi.fn()}>
        <button type="button">ログイン</button>
      </GuestIntroduction>,
    );
    const signal = fetchMock.mock.calls[0][1].signal;
    act(() => vi.advanceTimersByTime(15_000));
    expect(signal.aborted).toBe(true);
    expect(
      screen.getByText("参加企業のプレビューは現在表示できません。"),
    ).toBeVisible();
    mounted.unmount();
  });
  it("discards an outstanding preview when authentication replaces the page", async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    );
    const mounted = render(
      <GuestIntroduction enabled onRequireLogin={vi.fn()}>
        ログイン
      </GuestIntroduction>,
    );
    const signal = fetchMock.mock.calls[0][1].signal;
    mounted.unmount();
    await act(async () => resolve(json({ companies: [publicCompany] })));
    expect(signal.aborted).toBe(true);
    expect(screen.queryByText(publicCompany.name)).not.toBeInTheDocument();
  });
});

describe("guest login gate", () => {
  it.each([
    "search",
    "details",
    "favorite",
    "industry",
    "session",
    "navigation",
  ])(
    "gates %s, traps focus and restores the invoking control",
    async (control) => {
      await guest();
      const trigger =
        control === "search"
          ? screen.getByRole("button", { name: "ログインして検索" })
          : control === "details"
            ? screen.getByRole("link", { name: "詳細を見る" })
            : control === "favorite"
              ? screen.getByRole("button", {
                  name: `${publicCompany.name}を気になるに追加`,
                })
              : control === "industry"
                ? screen.getByRole("button", { name: "業種" })
                : control === "session"
                  ? screen.getByRole("radio", { name: "午前の部" })
                  : within(
                      screen.getByRole("navigation", {
                        name: "メインナビゲーション",
                      }),
                    ).getByRole("link", { name: "会場マップ" });
      await userEvent.click(trigger);
      const modal = dialog();
      const close = within(modal).getByRole("button", { name: "閉じる" });
      const login = within(modal).getByRole("button", {
        name: "学校のメールアドレスでログイン",
      });
      expect(close).toHaveFocus();
      await userEvent.tab();
      expect(login).toHaveFocus();
      await userEvent.tab({ shift: true });
      expect(close).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
  it("requires explicit keyboard activation to open the search login dialog", async () => {
    await guest();
    const search = screen.getByRole("button", { name: "ログインして検索" });
    search.focus();
    await userEvent.keyboard("a");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(search).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(dialog()).toBeVisible();
    fireEvent(dialog(), new Event("cancel", { cancelable: true }));
    expect(search).toHaveFocus();
  });
  it("closes from the footer and the backdrop without repeating the gate", async () => {
    await guest();
    const search = screen.getByRole("button", { name: "ログインして検索" });
    await userEvent.click(search);
    await userEvent.click(
      within(dialog()).getByRole("button", { name: "閉じる" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(search).toHaveFocus();
    await userEvent.click(search);
    fireEvent.click(dialog());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("remembers the selected menu when starting login", async () => {
    await guest();
    const nav = screen.getByRole("navigation", {
      name: "メインナビゲーション",
    });
    await userEvent.click(
      within(nav).getByRole("link", { name: "会場マップ" }),
    );
    await userEvent.click(
      within(dialog()).getByRole("button", {
        name: "学校のメールアドレスでログイン",
      }),
    );
    await waitFor(() =>
      expect(sessionStorage.getItem("guidance-return-route")).toBe("/map/"),
    );
  });
  it("leaves authenticated companies available through the normal private endpoint", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/me")
        return json({
          user: {
            sub: "synthetic",
            email: "synthetic@example.invalid",
            name: "テスト",
          },
        });
      if (path === "/api/guidance") return json(fixture());
      if (path === "/api/bookmarks") return json({ company_ids: [] });
      if (path === "/api/preferences")
        return json({
          department: "電子制御工学科",
          grade: 4,
          roster_number: 7,
        });
      if (path === "/api/home")
        return json({
          event_id: "synthetic",
          roster_configured: true,
          tasks: [],
        });
      return json({}, 503);
    });
    localStorage.setItem("guidance-first-visit-tour", "1");
    render(<GuidanceTestApp />);
    await screen.findByRole("button", { name: "ユーザーメニュー" });
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith("/api/guidance"),
      ),
    ).toBe(true);
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).endsWith("/api/preview"),
      ),
    ).toBe(false);
  });
});
