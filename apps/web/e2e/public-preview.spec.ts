import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import {
  API,
  UI,
  expectPublicPreview,
  readOfflineSnapshot,
} from "./offline-fixtures";

type PreviewCompany = {
  name: string;
  session: "AM" | "PM";
  booth: number;
  industries: string[];
};

const loginLabel = "学校のメールアドレスでログイン";
const preview = (page: Page) =>
  page.getByRole("region", { name: "参加企業のプレビュー", exact: true });
const loginDialog = (page: Page) =>
  page.getByRole("dialog", {
    name: "ログインしてすべての機能を使う",
    exact: true,
  });
const desktopMenu = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "メインナビゲーション" })
    .getByRole("link", { name, exact: true });

async function finishLogin(page: Page) {
  await expect(
    page.getByRole("heading", { name: "検証用ログイン" }),
  ).toBeVisible();
  await page.getByLabel("検証アカウント").selectOption("presentation");
  await page.getByRole("button", { name: "検証用アカウントで続ける" }).click();
  await page.waitForURL((url) => url.origin === UI);
  const response = await page.request.get(`${API}/api/preferences`);
  expect(response.status()).toBe(200);
  const preferences = await response.json();
  const roster = page.getByRole("dialog", { name: "名簿番号の設定" });
  if (preferences.roster_number === null) {
    await expect(roster).toBeVisible();
    await roster.getByRole("spinbutton", { name: "名簿番号" }).fill("7");
    await roster.getByRole("button", { name: "保存する", exact: true }).click();
  }
  await expect(
    page.getByRole("button", { name: "ユーザーメニュー", exact: true }),
  ).toBeVisible();
}

test("public preview has a fixed allowlist and cannot enumerate the private dataset", async ({
  request,
  page,
}) => {
  const response = await request.get(`${API}/api/preview`);
  expect(response.status()).toBe(200);
  const payload: { companies: PreviewCompany[] } = await response.json();
  expect(Object.keys(payload)).toEqual(["companies"]);
  expect(payload.companies).toHaveLength(3);
  for (const company of payload.companies) {
    expect(Object.keys(company).sort()).toEqual([
      "booth",
      "industries",
      "name",
      "session",
    ]);
    expect(company.name).toMatch(/^架空/);
    expect(["AM", "PM"]).toContain(company.session);
    expect(Number.isInteger(company.booth)).toBe(true);
    expect(company.industries.every((value) => typeof value === "string")).toBe(
      true,
    );
  }
  expect(JSON.stringify(payload)).not.toMatch(
    /source_page|company_id|roster|assignment|document|task|url|forms\.|X-Amz-/i,
  );
  const withCookie = await request.get(`${API}/api/preview`, {
    headers: { Cookie: "guidance_session=invalid-preview-session" },
  });
  expect(withCookie.status()).toBe(200);
  expect(await withCookie.json()).toEqual(payload);
  expect(withCookie.headers()["set-cookie"]).toBeUndefined();
  for (const query of [
    "q=架空",
    "session=PM",
    "limit=10000",
    "offset=3",
    "id=PM-2",
    "seed=next",
    "page=2",
    "company=PM-2",
    "unknown=1",
  ]) {
    const rejected = await request.get(`${API}/api/preview?${query}`);
    expect(rejected.status(), query).toBe(400);
    expect(await rejected.text()).not.toContain(payload.companies[0].name);
  }
  expect((await request.get(`${API}/api/preview/PM-2`)).status()).toBe(404);
  for (const path of [
    "/api/guidance",
    "/api/preferences",
    "/api/bookmarks",
    "/api/home",
    "/api/documents/guide",
    "/api/documents/guide/url",
  ])
    expect((await request.get(`${API}${path}`)).status(), path).toBe(401);

  await page.goto("/search/");
  await preview(page).getByRole("button", { name: loginLabel }).first().click();
  await finishLogin(page);
  const full = await page.request.get(`${API}/api/guidance`);
  expect(full.status()).toBe(200);
  const privatePayload = await full.json();
  expect(privatePayload.companies).toHaveLength(4);
  expect(
    privatePayload.companies.some(
      (company: { name: string }) =>
        !payload.companies.some(
          (publicCompany) => publicCompany.name === company.name,
        ),
    ),
  ).toBe(true);
  const authenticatedPreview = await page.request.get(`${API}/api/preview`);
  expect(authenticatedPreview.status()).toBe(200);
  expect(await authenticatedPreview.json()).toEqual(payload);
});

test("guest preview fetches no private data and gates menus with a reversible login dialog", async ({
  page,
}) => {
  const privateRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      url.origin === API &&
      /^\/api\/(guidance|preferences|bookmarks|home|documents)(\/|$)/.test(
        url.pathname,
      )
    )
      privateRequests.push(url.pathname);
  });
  await page.context().addCookies([
    {
      name: "guidance_session",
      value: "preview-cookie-must-not-travel",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
    },
    {
      name: "preview_credential_probe",
      value: "synthetic",
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
    },
  ]);
  const identityRequest = page.waitForRequest(`${API}/api/me`);
  const previewResponse = page.waitForResponse(`${API}/api/preview`);
  await page.goto("/");
  expect((await (await identityRequest).allHeaders()).cookie).toContain(
    "preview_credential_probe=synthetic",
  );
  const sample = await previewResponse;
  expect(sample.status()).toBe(200);
  expect((await sample.request().allHeaders()).cookie).toBeUndefined();
  await expect(preview(page).locator(".company-card")).toHaveCount(3);
  expect(privateRequests).toEqual([]);
  expect((await readOfflineSnapshot(page)).active).toBeNull();
  const search = preview(page).getByRole("searchbox", {
    name: "企業名・業種・ブース番号で検索",
  });
  await search.click();
  await expect(loginDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  for (const control of [
    preview(page)
      .getByRole("link", { name: "詳細を見る", exact: true })
      .first(),
    preview(page)
      .getByRole("button", { name: /を気になるに追加$/ })
      .first(),
  ]) {
    await control.click();
    await expect(loginDialog(page)).toBeVisible();
    await loginDialog(page)
      .getByRole("button", { name: "閉じる", exact: true })
      .click();
    await expect(control).toBeFocused();
  }
  expect(privateRequests).toEqual([]);
  const target = desktopMenu(page, "スケジュール");
  await target.click();
  await expect(loginDialog(page)).toBeVisible();
  await expect(
    loginDialog(page).getByRole("button", { name: loginLabel }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(loginDialog(page)).toBeHidden();
  await expect(target).toBeFocused();
  await expect(page).toHaveURL("/");
  await target.click();
  await loginDialog(page)
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(target).toBeFocused();
  await target.click();
  await loginDialog(page).getByRole("button", { name: loginLabel }).click();
  await finishLogin(page);
  await expect(page).toHaveURL("/schedule/");
  await expect(
    page.getByRole("heading", { name: "スケジュール", level: 1 }),
  ).toBeVisible();
});

test("mobile preview stays within the viewport and keeps login available when samples cannot load", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route(`${API}/api/preview`, (route) => route.abort("failed"));
  await page.goto("/");
  await expect(
    preview(page).getByRole("button", { name: loginLabel }).first(),
  ).toBeEnabled();
  const target = page
    .getByRole("navigation", { name: "モバイルナビゲーション" })
    .getByRole("link", { name: "マップ", exact: true });
  await target.click();
  const dialog = loginDialog(page);
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: loginLabel }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole("button", { name: "閉じる", exact: true }),
  ).toBeInViewport();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(target).toBeFocused();
  await page.unroute(`${API}/api/preview`);
  await page.route(`${API}/api/preview`, (route) =>
    route.fulfill({
      contentType: "application/json",
      body: '{"companies":[]}',
    }),
  );
  await page.reload();
  await expect(
    preview(page).getByRole("button", { name: loginLabel }).first(),
  ).toBeEnabled();
  await expect(preview(page).locator(".company-card")).toHaveCount(0);
});

test("mobile keyboard navigation reaches only the complete visible sample card", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await expectPublicPreview(page);
  const search = preview(page).getByRole("searchbox", {
    name: "企業名・業種・ブース番号で検索",
  });
  await search.focus();
  const focusedCompanies: string[] = [];
  for (let step = 0; step < 14; step++) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const active = document.activeElement;
      const card = active?.closest(".company-card");
      const container = active?.closest(".welcome-preview-window");
      const rect = active?.getBoundingClientRect();
      const bounds = container?.getBoundingClientRect();
      return {
        company: card?.querySelector("h2")?.textContent?.trim() || "",
        insidePreview:
          !rect ||
          !bounds ||
          (rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1),
      };
    });
    if (focused.company) focusedCompanies.push(focused.company);
    expect(focused.insidePreview).toBe(true);
    await expect(loginDialog(page)).toBeHidden();
  }
  expect(focusedCompanies.length).toBeGreaterThan(0);
  expect([...new Set(focusedCompanies)]).toEqual(["架空あおばソフト"]);
  expect(
    await preview(page)
      .locator(".welcome-preview-window")
      .evaluate((element) => element.scrollTop),
  ).toBe(0);
});
