import { requireValue } from "../tests/required";
import { test, expect } from "./fixtures";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { largeFixture } from "../tests/fixtures";
import { expectPublicPreview, resetInterests } from "./offline-fixtures";
import { captureCurrentPDF, returnToApplication } from "./pdf-navigation";

const API = "http://127.0.0.1:3371";
const ISSUER = "http://127.0.0.1:3372";
const OBJECTS = "http://127.0.0.1:3373";
const BUCKET = "synthetic-guidance-documents";
const TASKLY = "http://127.0.0.1:3374";
type TasklyFixture = {
  event_id: string;
  users: Record<string, number>;
  sessions: Record<string, string>;
  bindings: Record<string, number>;
};
async function tasklyFixture(
  request: APIRequestContext,
): Promise<TasklyFixture> {
  const response = await request.get(`${TASKLY}/__test/fixture`);
  expect(response.status()).toBe(200);
  return response.json();
}
async function tasklyOperation(
  request: APIRequestContext,
  fixture: TasklyFixture,
  alias: string,
  query: string,
) {
  const response = await request.post(`${TASKLY}/graphql/`, {
    headers: { Authorization: `Bearer ${fixture.sessions[alias]}` },
    data: { query },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.errors).toBeUndefined();
  return body.data;
}
async function canonicalCompleted(
  request: APIRequestContext,
  fixture: TasklyFixture,
  alias: string,
  key: string,
) {
  const data = await tasklyOperation(
    request,
    fixture,
    alias,
    `{ tasks(q:"Synthetic ${key}",limit:50) { items { id is_completed } } }`,
  );
  const task = data.tasks.items.find(
    (item: { id: number | string }) =>
      String(item.id) === String(fixture.bindings[key]),
  );
  expect(task).toBeDefined();
  return task.is_completed as boolean;
}
const homeTask = (page: Page, key: string) =>
  page.locator(`.home-task-row[data-task-id="${key}"]`);
const nav = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "メインナビゲーション" })
    .getByRole("link", { name, exact: false });
const documentLink = (page: Page) =>
  page
    .getByRole("banner")
    .getByRole("link", { name: "配布資料の案内", exact: true });
const rosterDialog = (page: Page) =>
  page.getByRole("dialog", { name: "名簿番号の設定" });

async function openAccount(page: Page) {
  const menu = page.getByRole("menu", {
    name: "ユーザーメニュー",
    exact: true,
  });
  if (!(await menu.isVisible()))
    await page
      .getByRole("button", { name: "ユーザーメニュー", exact: true })
      .click();
  await expect(menu).toBeVisible();
  return menu;
}
async function accountAction(page: Page, name: string) {
  const menu = await openAccount(page);
  await menu.getByRole("menuitem", { name, exact: true }).click();
}
async function expectAccountNumber(page: Page, number: number) {
  const menu = await openAccount(page);
  await expect(menu).toContainText(new RegExp(`Ec4.*${number}番`));
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
}
async function chooseRoster(page: Page, number: number) {
  const dialog = rosterDialog(page);
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("spinbutton", { name: "名簿番号" })
    .fill(String(number));
  await dialog.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(dialog).not.toBeVisible();
}
async function login(
  page: Page,
  subject: string,
  path = "/search/",
  setup = true,
) {
  await page.goto(path);
  await page
    .getByRole("button", { name: "学校のメールアドレスでログイン" })
    .click();
  await expect(
    page.getByRole("heading", { name: "検証用ログイン" }),
  ).toBeVisible();
  await page.getByLabel("検証アカウント").selectOption(subject);
  await page.getByRole("button", { name: "検証用アカウントで続ける" }).click();
  await page.waitForURL((url) => url.origin === "http://127.0.0.1:3300");
  const response = await page.request.get(`${API}/api/preferences`);
  expect(response.status()).toBe(200);
  const preference = await response.json();
  if (preference.roster_number === null) {
    await expect(rosterDialog(page)).toBeVisible();
    if (setup) await chooseRoster(page, 7);
  }
  if (setup)
    await expect(
      page.getByRole("button", { name: "ユーザーメニュー", exact: true }),
    ).toBeVisible();
}

test.describe("First-visit guide tour", () => {
  test.use({ firstVisitTour: true });

  async function loginToTour(page: Page, path: string) {
    await login(page, "presentation", path, false);
    if (await rosterDialog(page).isVisible()) await chooseRoster(page, 7);
    return page.getByRole("region", { name: "ガイドツアー" });
  }

  test("focuses each real desktop link and preserves the entry URL", async ({
    page,
  }) => {
    const path = "/search/?session=AM";
    const tour = await loginToTour(page, path);
    const home = nav(page, "ホーム");
    await expect(home).toBeFocused();
    await expect(tour.getByRole("button", { name: "戻る" })).toBeDisabled();
    await page.keyboard.press("Shift+Tab");
    await expect(tour.getByRole("button", { name: "次へ" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(home).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tour.getByRole("button", { name: "スキップ" })).toBeFocused();

    await tour.getByRole("button", { name: "次へ" }).click();
    await expect(nav(page, "探す")).toBeFocused();
    await tour.getByRole("button", { name: "戻る" }).click();
    await expect(home).toBeFocused();
    for (const [index, title] of [
      "探す",
      "スケジュール",
      "会場マップ",
      "気になる",
      "配布資料の案内",
    ].entries()) {
      await tour.getByRole("button", { name: "次へ" }).click();
      const target =
        title === "配布資料の案内" ? documentLink(page) : nav(page, title);
      await expect(target).toBeFocused();
      await expect(tour.getByRole("heading", { name: title })).toBeVisible();
      await expect(tour.getByText(`${index + 2} / 6`)).toBeVisible();
    }
    await tour.getByRole("button", { name: "はじめる" }).click();
    await expect(tour).toBeHidden();
    await expect(page.getByRole("main")).toBeFocused();
    await expect(documentLink(page)).not.toHaveAttribute("aria-describedby");
    await expect(page).toHaveURL(path);
    await page.reload();
    await expect(page.getByRole("heading", { name: "探す" })).toBeVisible();
    await expect(tour).toBeHidden();
  });

  test("highlights the usable mobile navigation and remembers skipping", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const tour = await loginToTour(page, "/documents/");
    const mobile = page.getByRole("navigation", {
      name: "モバイルナビゲーション",
    });
    const next = tour.getByRole("button", { name: "次へ" });
    await expect(mobile.getByRole("link", { name: "ホーム" })).toBeFocused();
    await expect(next).toBeInViewport();
    const panelSize = await tour.evaluate((panel) => ({
      scroll: panel.scrollWidth,
      inner: panel.clientWidth,
    }));
    expect(panelSize.scroll).toBe(panelSize.inner);
    await next.click();
    const search = mobile.getByRole("link", { name: "探す" });
    await expect(search).toBeFocused();
    expect(requireValue(await tour.boundingBox()).y).toBeLessThan(
      requireValue(await search.boundingBox()).y,
    );
    await search.click();
    await expect(page).toHaveURL("/search/");
    await expect(tour).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(nav(page, "探す")).toBeFocused();
    await tour.getByRole("button", { name: "スキップ" }).click();
    await expect(tour).toBeHidden();
    await page.goto("/favorites/");
    await expect(
      page.getByRole("heading", { name: "気になる", exact: true }),
    ).toBeVisible();
    await expect(tour).toBeHidden();
  });
});

async function assertCompanyCount(page: Page, count: number) {
  await expect(page.locator(".company-card")).toHaveCount(count);
}
async function verifyLongIndustryFits(page: Page) {
  const group = await industries(page);
  const longIndustry = group.getByRole("button", { name: /^架空の研究開発/ });
  await industryChip(longIndustry, true);
  await assertCompanyCount(page, 1);
  await expect
    .poll(() => page.locator("body").evaluate((body) => body.scrollWidth))
    .toBeLessThanOrEqual(requireValue(page.viewportSize()).width);
  await industryChip(
    group.getByRole("button", { name: "研究", exact: true }),
    true,
  );
  // OR matching must not duplicate a company matching both selected industries.
  await assertCompanyCount(page, 1);
  await page
    .locator(".industry-options")
    .getByRole("button", { name: "業種を解除", exact: true })
    .click();
  await assertCompanyCount(page, 4);
}
async function industryChip(input: Locator, selected: boolean) {
  if ((await input.getAttribute("aria-pressed")) !== String(selected))
    await input.click();
  await expect(input).toHaveAttribute("aria-pressed", String(selected));
}
async function industries(page: Page) {
  const group = page.getByRole("group", { name: "業種", exact: true });
  if (!(await group.isVisible()))
    await page
      .locator(".industry-filter")
      .getByRole("button", { name: /^業種/ })
      .click();
  await expect(group).toBeVisible();
  return group;
}

async function renderedMapPixels(page: Page, image: Locator) {
  const screenshot = await image.screenshot();
  return page.evaluate(async (bytes) => {
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(bytes)], { type: "image/png" }),
    );
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Canvas color sampling requires a 2D context");
    context.drawImage(bitmap, 0, 0);
    const at = (x: number, y: number) =>
      Array.from(
        context.getImageData(
          Math.floor(x * bitmap.width),
          Math.floor(y * bitmap.height),
          1,
          1,
        ).data,
      ).slice(0, 3);
    return {
      paper: at(0.85, 0.75),
      selectedFill: at(0.13, 0.2),
      selectedNumeral: at(0.2, 0.2),
      otherFill: at(0.58, 0.2),
      otherNumeral: at(0.65, 0.2),
    };
  }, Array.from(screenshot));
}

function mapPixelContrast(first: number[], second: number[]) {
  const luminance = (pixel: number[]) =>
    pixel.reduce((sum, channel, index) => {
      const srgb = channel / 255;
      const linear =
        srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][index];
    }, 0);
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function expectCenteredIcon(icon: Locator, input: Locator) {
  await expect(icon).toBeVisible();
  const iconBounds = requireValue(await icon.boundingBox());
  const inputBounds = requireValue(await input.boundingBox());
  expect(
    Math.abs(
      iconBounds.y +
        iconBounds.height / 2 -
        inputBounds.y -
        inputBounds.height / 2,
    ),
  ).toBeLessThanOrEqual(1);
  expect(iconBounds.x).toBeGreaterThan(inputBounds.x);
  expect(iconBounds.x + iconBounds.width).toBeLessThan(
    inputBounds.x + inputBounds.width,
  );
}
async function expectUnobstructed(control: Locator) {
  await expect(control).toBeVisible();
  expect(
    await control.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return node.contains(
        document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2,
        ),
      );
    }),
  ).toBe(true);
}
async function expectCompanyActionSizing(
  page: Page,
  google: Locator,
  favorite: Locator,
) {
  const sizing = (control: Locator) =>
    control.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        radius: style.borderRadius,
        minHeight: style.minHeight,
        paddingLeft: style.paddingLeft,
        paddingRight: style.paddingRight,
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
      };
    });
  expect(await sizing(google)).toEqual(await sizing(favorite));
  const before = requireValue(await google.boundingBox());
  const favoriteBox = requireValue(await favorite.boundingBox());
  expect(before.height).toBeCloseTo(favoriteBox.height, 1);
  expect(before.height).toBeGreaterThanOrEqual(32);
  await page.mouse.move(0, 0);
  await expect
    .poll(() =>
      google.evaluate((node) => getComputedStyle(node).backgroundColor),
    )
    .toBe("rgba(0, 0, 0, 0)");
  let favoriteHover: { background: string; color: string } | undefined;
  if ((await favorite.getAttribute("aria-pressed")) === "false") {
    await favorite.hover();
    await expect
      .poll(() =>
        favorite.evaluate((node) => getComputedStyle(node).backgroundColor),
      )
      .not.toBe("rgba(0, 0, 0, 0)");
    await favorite.evaluate(async (node) => {
      await Promise.all(
        node.getAnimations().map((animation) => animation.finished),
      );
    });
    favoriteHover = await favorite.evaluate((node) => ({
      background: getComputedStyle(node).backgroundColor,
      color: getComputedStyle(node).color,
    }));
  }
  await google.hover();
  await expect
    .poll(() =>
      google.evaluate((node) => getComputedStyle(node).backgroundColor),
    )
    .not.toBe("rgba(0, 0, 0, 0)");
  if (favoriteHover) {
    await expect
      .poll(() =>
        google.evaluate((node) => ({
          background: getComputedStyle(node).backgroundColor,
          color: getComputedStyle(node).color,
        })),
      )
      .toEqual(favoriteHover);
  }
  expect(
    await google.evaluate((node) => getComputedStyle(node).textDecorationLine),
  ).toBe("none");
  expect(requireValue(await google.boundingBox()).height).toBe(before.height);
  await favorite.focus();
  await page.keyboard.press("Tab");
  await expect(google).toBeFocused();
  expect(
    await google.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).outlineWidth),
    ),
  ).toBeGreaterThan(0);
}
async function expectTextOnlyHover(page: Page, link: Locator) {
  await link.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const normal = await link.evaluate((node) => ({
    color: getComputedStyle(node).color,
    background: getComputedStyle(node).backgroundColor,
  }));
  const documentBox = () =>
    link.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return {
        x: rect.x + scrollX,
        y: rect.y + scrollY,
        width: rect.width,
        height: rect.height,
      };
    });
  const before = await documentBox();
  await link.hover();
  await expect
    .poll(() => link.evaluate((node) => getComputedStyle(node).color))
    .not.toBe(normal.color);
  expect(
    await link.evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toBe(normal.background);
  expect(normal.background).toBe("rgba(0, 0, 0, 0)");
  expect(
    await link.evaluate((node) => getComputedStyle(node).textDecorationLine),
  ).toBe("none");
  expect(await documentBox()).toEqual(before);
}

test("Taskly branding, social metadata and legacy URLs are usable before login", async ({
  page,
}, info) => {
  await page.goto("/index.html?view=map&focus=AM-1#booth");
  await expect(
    page.getByRole("button", { name: "学校のメールアドレスでログイン" }),
  ).toBeVisible();
  await expect(page.locator(".welcome-action").getByRole("alert")).toHaveCount(
    0,
  );
  await expect(
    page.getByText("長岡高専の学生向け", { exact: true }),
  ).toBeVisible();
  const introduction = page.getByRole("region", {
    name: "参加企業のプレビュー",
    exact: true,
  });
  await expect(introduction.locator(".company-card")).toHaveCount(3);
  await expect(introduction).toContainText("参加企業の一部を表示しています");
  await expect(page.locator(".home-task-row")).toHaveCount(0);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page
        .getByRole("button", {
          name: "学校のメールアドレスでログイン",
          exact: true,
        })
        .scrollIntoViewIfNeeded();
      await expect(
        page.getByRole("button", {
          name: "学校のメールアドレスでログイン",
          exact: true,
        }),
      ).toBeInViewport({ ratio: 1 });
      expect(
        await page.locator("body").evaluate((body) => body.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.screenshot({
        path: info.outputPath(`guest-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => new URL(page.url()).pathname).toBe("/map/");
  expect(new URL(page.url()).searchParams.has("view")).toBe(false);
  expect(new URL(page.url()).searchParams.get("focus")).toBe("AM-1");
  expect(new URL(page.url()).hash).toBe("#booth");
  const brand = page.getByRole("link", {
    name: "Taskly 企業ガイダンス ホーム",
  });
  const logo = brand.getByRole("img", { name: "Taskly", exact: true });
  await expect(logo).toHaveAttribute("src", "/taskly-logo.svg");
  await expect
    .poll(() =>
      logo.evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const site = "https://nnct-corp-guidance-2026.taskly.iy0306.com/";
  const image = `${site}ogp.jpg`;
  for (const [property, content] of Object.entries({
    "og:type": "website",
    "og:site_name": "Taskly",
    "og:title": "企業ガイダンス | Taskly",
    "og:description":
      "企業情報、見学スケジュール、指定企業、会場マップを確認できます。",
    "og:url": site,
    "og:locale": "ja_JP",
    "og:image": image,
    "og:image:type": "image/jpeg",
    "og:image:width": "1920",
    "og:image:height": "1080",
  }))
    await expect(page.locator(`meta[property="${property}"]`)).toHaveAttribute(
      "content",
      content,
    );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
  await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
    "content",
    image,
  );
  const ogp = await page.request.get("/ogp.jpg");
  expect(ogp.status()).toBe(200);
  expect(ogp.headers()["content-type"]).toBe("image/jpeg");
  expect((await ogp.body()).subarray(0, 3)).toEqual(
    Buffer.from([0xff, 0xd8, 0xff]),
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    site,
  );
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "https://cdn.taskly.iy0306.com/assets/favicon.webp",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "https://cdn.taskly.iy0306.com/assets/apple-touch-icon.png",
  );
  await expect(page.locator("body")).not.toContainText(
    "企業との出会いを、もっと身近に。",
  );
  await page.setViewportSize({ width: 320, height: 844 });
  const logoBox = requireValue(await logo.boundingBox());
  const labelBox = requireValue(
    await brand.getByText("企業ガイダンス", { exact: true }).boundingBox(),
  );
  expect(logoBox.x + logoBox.width).toBeLessThan(labelBox.x);
  expect(
    Math.abs(logoBox.y + logoBox.height / 2 - labelBox.y - labelBox.height / 2),
  ).toBeLessThan(3);
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(320);
  for (const path of [
    "/",
    "/search/",
    "/favorites/",
    "/schedule/",
    "/documents/",
    "/map/",
  ]) {
    // The static server has no SPA fallback: these succeed only when Next
    // really exported every page, including paths visited directly on reload.
    const response = await page.request.get(path);
    expect(response.status()).toBe(200);
    expect(await response.text()).toContain(
      `rel="canonical" href="${new URL(path, site).href}"`,
    );
  }
});

test("authenticated menu, brand and history navigation keep the same document and session", async ({
  page,
}) => {
  await login(page, "routing", "/");
  const origin = await page.evaluate(() => performance.timeOrigin);
  const requests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      request.isNavigationRequest() ||
      (url.origin === API && url.pathname === "/api/me")
    )
      requests.push(url.pathname);
  });

  const expectView = async (name: string) => {
    await expect(
      page.getByRole("heading", { name, level: 1, exact: true }),
    ).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(origin);
  };
  await nav(page, "探す").click();
  await expectView("探す");
  await nav(page, "スケジュール").click();
  await expectView("スケジュール");
  await page
    .getByRole("link", { name: "Taskly 企業ガイダンス ホーム", exact: true })
    .click();
  await expectView("ホーム");
  await page.goBack();
  await expectView("スケジュール");
  await page.goForward();
  await expectView("ホーム");
  expect(requests).toEqual([]);
});

test("a visitor without a session can open and reload the sign-in page without an expiration warning", async ({
  page,
}) => {
  for (const reload of [false, true]) {
    const identity = page.waitForResponse(
      (response) =>
        response.url() === `${API}/api/me` &&
        response.request().method() === "GET",
    );
    if (reload) await page.reload();
    else await page.goto("/");
    expect((await identity).status()).toBe(401);
    const action = page.locator(".welcome-action");
    await expect(
      action.getByRole("button", {
        name: "学校のメールアドレスでログイン",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(action.getByRole("alert")).toHaveCount(0);
    await expectPublicPreview(page);
    await expect(page.locator(".home-task-row")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(
      /検証ユーザー|@example\.test|架空ホール|検証専用データ/,
    );
  }
});

test("First Ec4 roster setup validates, personalizes, persists and can be changed", async ({
  page,
}) => {
  await login(page, "onboarding", "/", false);
  const dialog = rosterDialog(page);
  await expect(dialog).toContainText("Ec4");
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await dialog.getByRole("spinbutton", { name: "名簿番号" }).fill("99");
  await dialog.getByRole("button", { name: "保存する", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(
    (await (await page.request.get(`${API}/api/preferences`)).json())
      .roster_number,
  ).toBeNull();
  await chooseRoster(page, 7);
  await expectAccountNumber(page, 7);
  await nav(page, "気になる").click();
  await expect(
    page.getByRole("heading", { name: "指定企業", exact: true }),
  ).toBeVisible();
  await expect(page.locator("body")).toContainText("架空あおばソフト");
  await expect(page.locator("body")).not.toContainText("架空ホール");
  await page.reload();
  await expect(rosterDialog(page)).not.toBeVisible();
  await expectAccountNumber(page, 7);
  await accountAction(page, "名簿番号の設定");
  await expect(
    dialog.getByRole("spinbutton", { name: "名簿番号" }),
  ).toHaveValue("7");
  await chooseRoster(page, 8);
  expect(
    (await (await page.request.get(`${API}/api/preferences`)).json())
      .roster_number,
  ).toBe(8);
  await page.reload();
  await expectAccountNumber(page, 8);
  expect(new URL(page.url()).searchParams.has("roster_number")).toBe(false);
});

test("Search filters and saved companies survive reload through real MySQL", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "alice", "/search/");
  expect(new URL(page.url()).pathname).toBe("/search/");
  await assertCompanyCount(page, 4);
  const searchInput = page.getByRole("searchbox", {
    name: "企業名・業種・ブース番号で検索",
    exact: true,
  });
  await expect(page.locator(".company-search-icon svg")).toBeVisible();
  const industryToggle = page
    .locator(".industry-filter")
    .getByRole("button", { name: /^業種/ });
  const collapsedInput = requireValue(await searchInput.boundingBox());
  await industryToggle.click();
  await expect(industryToggle).toHaveAttribute("aria-expanded", "true");
  const expandedInput = requireValue(await searchInput.boundingBox());
  const toggleBounds = requireValue(await industryToggle.boundingBox());
  const optionsBounds = requireValue(
    await page.locator(".industry-options").boundingBox(),
  );
  const rowBounds = requireValue(
    await page.locator(".search-row").boundingBox(),
  );
  expect(expandedInput).toEqual(collapsedInput);
  expect(expandedInput.height).toBe(48);
  expect(toggleBounds.height).toBe(48);
  expect(toggleBounds.y).toBe(expandedInput.y);
  expect(optionsBounds.x).toBeCloseTo(rowBounds.x, 0);
  expect(optionsBounds.width).toBeCloseTo(rowBounds.width, 0);
  expect(optionsBounds.y).toBeGreaterThanOrEqual(
    expandedInput.y + expandedInput.height,
  );
  const keyboardChip = page
    .getByRole("group", { name: "業種", exact: true })
    .getByRole("button", { name: "情報処理", exact: true });
  await keyboardChip.focus();
  await page.keyboard.press("Enter");
  await expect(keyboardChip).toHaveAttribute("aria-pressed", "true");
  await assertCompanyCount(page, 1);
  await page.keyboard.press("Space");
  await expect(keyboardChip).toHaveAttribute("aria-pressed", "false");
  await assertCompanyCount(page, 4);
  await verifyLongIndustryFits(page);
  let group = await industries(page);
  await industryChip(
    group.getByRole("button", { name: "情報処理", exact: true }),
    true,
  );
  await industryChip(
    group.getByRole("button", { name: "機械", exact: true }),
    true,
  );
  await assertCompanyCount(page, 2);
  expect(new Set(new URL(page.url()).searchParams.getAll("industry"))).toEqual(
    new Set(["情報処理", "機械"]),
  );
  await page.reload();
  await assertCompanyCount(page, 2);
  group = await industries(page);
  await expect(
    group.getByRole("button", { name: "情報処理", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    group.getByRole("button", { name: "機械", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .locator(".industry-options")
    .getByRole("button", { name: "業種を解除", exact: true })
    .click();
  await page.getByRole("searchbox").fill("あおば");
  await assertCompanyCount(page, 1);
  await expect
    .poll(() => new URL(page.url()).searchParams.get("q"))
    .toBe("あおば");
  const savedResponse = page.waitForResponse(
    (response) =>
      response.url() === `${API}/api/bookmarks/AM-1` &&
      response.request().method() === "PUT",
  );
  await page
    .getByRole("button", {
      name: "架空あおばソフトを気になるに追加",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "架空あおばソフトを気になるから解除",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  expect((await savedResponse).status()).toBe(204);
  await expect(
    page.getByRole("button", {
      name: "架空あおばソフトを気になるから解除",
      exact: true,
    }),
  ).toBeEnabled();
  await page.reload();
  await assertCompanyCount(page, 1);
  await expect(page.getByRole("searchbox")).toHaveValue("あおば");
  await expect(
    page.getByRole("button", {
      name: "架空あおばソフトを気になるから解除",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("searchbox").fill("");
  await page
    .getByRole("checkbox", { name: "気になるのみ", exact: true })
    .press("Space");
  await expect(
    page.getByRole("checkbox", { name: "気になるのみ", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 1);
  await page
    .getByRole("checkbox", { name: "気になるのみ", exact: true })
    .press("Space");
  await expect(
    page.getByRole("checkbox", { name: "気になるのみ", exact: true }),
  ).not.toBeChecked();
  await page.getByRole("radio", { name: "午後の部", exact: true }).click();
  await assertCompanyCount(page, 2);
  group = await industries(page);
  await industryChip(
    group.getByRole("button", { name: "建設", exact: true }),
    true,
  );
  await assertCompanyCount(page, 1);
  await page.getByRole("searchbox").fill("存在しないキーワード");
  await expect(
    page.getByRole("heading", { name: "条件に合う企業が見つかりません" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "条件をリセット" }).click();
  await assertCompanyCount(page, 4);
});

test("Shared company URLs restore through OAuth and browser back/forward", async ({
  page,
}) => {
  await login(page, "routing", "/search/?company=AM-1&session=AM");
  const dialog = page.getByRole("dialog", {
    name: "架空あおばソフト",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  expect(new URL(page.url()).searchParams.get("company")).toBe("AM-1");
  await page.reload();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる" }).click();
  await expect(dialog).not.toBeVisible();
  expect(new URL(page.url()).searchParams.has("company")).toBe(false);
  await page
    .locator(".company-card")
    .filter({ hasText: "架空あおばソフト" })
    .getByRole("link", { name: "詳細を見る", exact: true })
    .click();
  await dialog.locator("summary").filter({ hasText: "会場マップ" }).click();
  await dialog
    .getByRole("link", { name: "マップページを開く", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/map/");
  const full = page.locator('.venue-map[data-mode="fullscreen"]');
  await expect(
    full.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    }),
  ).toHaveAttribute("data-selected", "true");
  await expect(
    full.getByRole("button", {
      name: "マップの表示をリセット",
      exact: true,
    }),
  ).toHaveAccessibleDescription("現在の倍率 100パーセント");
  await page.getByRole("link", { name: "探す", exact: true }).first().click();
  await assertCompanyCount(page, 2);
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await nav(page, "スケジュール").click();
  await expect(
    page.getByRole("heading", { name: "スケジュール", exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/schedule/");
  await page.goBack();
  await assertCompanyCount(page, 2);
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "スケジュール", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "見学前の準備", exact: true }),
  ).toHaveCount(0);
  await documentLink(page).click();
  await expect(
    page.getByRole("heading", { name: "配布資料の案内", level: 1 }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/documents/");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "配布資料の案内", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "見学前の準備", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "質問するとき", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: "検証用の筆記具" }),
  ).toBeVisible();
  await nav(page, "ホーム").click();
  await expect(
    page.getByRole("heading", { name: "ホーム", level: 1 }),
  ).toBeVisible();
  await expect(page).toHaveTitle("ホーム | 企業ガイダンス | Taskly");
});

test("Desktop map previews stay attached and hoverable without moving the map", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "map", "/map/");
  const full = page.locator('.venue-map[data-mode="fullscreen"]');
  const viewport = full.getByRole("region", {
    name: "操作できる会場マップ",
    exact: true,
  });
  const booth = full.getByRole("button", {
    name: "午前 ブース 2 架空いろは機械",
    exact: true,
  });
  const preview = full.getByRole("status", {
    name: "ポイント中の企業",
    exact: true,
  });
  const map = requireValue(await full.boundingBox());
  const url = page.url();
  await booth.hover();
  await expect(preview).toContainText("架空いろは機械");
  const box = requireValue(await booth.boundingBox());
  const point = { x: box.x + box.width / 2 + 8, y: box.y + box.height / 2 + 8 };
  const before = await viewport.evaluate((node) => ({
    left: node.scrollLeft,
    top: node.scrollTop,
  }));
  const initialPreview = requireValue(await preview.boundingBox());
  await page.mouse.move(point.x, point.y);
  await expect(preview).toBeVisible();
  expect(await preview.boundingBox()).toEqual(initialPreview);
  await page.mouse.move(
    box.x + box.width / 2,
    initialPreview.y + initialPreview.height / 2,
    { steps: 20 },
  );
  await expect(preview).toBeVisible();
  expect(await preview.evaluate((node) => node.matches(":hover"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(preview).toHaveCount(0);
  expect(page.url()).toBe(url);
  expect(
    await viewport.evaluate((node) => ({
      left: node.scrollLeft,
      top: node.scrollTop,
    })),
  ).toEqual(before);
  await expect(booth).toHaveAttribute("aria-pressed", "false");
  // The square drawing's booths are near its top. Zooming creates enough
  // real drag range to bring one beneath the bottom-edge cursor at scrollTop 0.
  for (let step = 0; step < 3; step++)
    await full
      .getByRole("button", { name: "マップを拡大", exact: true })
      .click();
  await expect(
    full.getByRole("button", { name: "マップの表示をリセット", exact: true }),
  ).toHaveAccessibleDescription("現在の倍率 175パーセント");
  // Keep the booth clear of scrollbar gutters while testing the preview
  // against the right and bottom edges of the map.
  const targets = [
    { x: map.x + map.width - 24, y: map.y + map.height * 0.45, edge: "right" },
    { x: map.x + map.width * 0.55, y: map.y + map.height - 24, edge: "bottom" },
  ];
  for (const target of targets) {
    await booth.scrollIntoViewIfNeeded();
    const source = requireValue(await booth.boundingBox());
    await page.mouse.move(
      source.x + source.width / 2,
      source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(target.x, target.y, { steps: 8 });
    await page.mouse.up();
    const actual = requireValue(await booth.boundingBox());
    const pointer = {
      x: Math.max(
        actual.x + 4,
        Math.min(target.x, actual.x + actual.width - 4),
      ),
      y: Math.max(
        actual.y + 4,
        Math.min(target.y, actual.y + actual.height - 4),
      ),
    };
    expect(
      await booth.evaluate((node, point) => {
        const hit = document.elementFromPoint(point.x, point.y);
        return hit === node || node.contains(hit);
      }, pointer),
    ).toBe(true);
    const hoverPan = await viewport.evaluate((node) => ({
      left: node.scrollLeft,
      top: node.scrollTop,
    }));
    // Enter the booth with the real pointer after releasing the drag capture.
    await page.mouse.move(0, 0);
    await page.mouse.move(pointer.x, pointer.y);
    await expect(preview).toBeVisible();
    const tooltip = requireValue(await preview.boundingBox());
    if (target.edge === "bottom") {
      expect(tooltip.y + tooltip.height).toBeCloseTo(actual.y, 0);
    } else {
      expect(tooltip.y).toBeCloseTo(actual.y + actual.height, 0);
    }
    expect(tooltip.x).toBeGreaterThanOrEqual(map.x + 7);
    expect(tooltip.y).toBeGreaterThanOrEqual(map.y - 1);
    expect(tooltip.x + tooltip.width).toBeLessThanOrEqual(
      map.x + map.width - 7,
    );
    expect(tooltip.y + tooltip.height).toBeLessThanOrEqual(
      map.y + map.height + 1,
    );
    await preview.hover();
    await expect(preview).toHaveText(/架空いろは機械/);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    expect(page.url()).toBe(url);
    expect(
      await viewport.evaluate((node) => ({
        left: node.scrollLeft,
        top: node.scrollTop,
      })),
    ).toEqual(hoverPan);
    await expect(booth).toHaveAttribute("aria-pressed", "false");
    await expect(
      full.getByRole("button", { name: "マップの表示をリセット", exact: true }),
    ).toHaveAccessibleDescription("現在の倍率 175パーセント");
  }
});

test.describe("Touch map preview behavior", () => {
  test.use({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  test("touch and coarse pointers open company details without a hover preview", async ({
    page,
  }) => {
    await login(page, "map", "/map/?focus=AM-1");
    const full = page.locator('.venue-map[data-mode="fullscreen"]');
    const booth = full.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    });
    const preview = full.getByRole("status", {
      name: "ポイント中の企業",
      exact: true,
    });
    expect(
      await page.evaluate(
        () => matchMedia("(hover: hover) and (pointer: fine)").matches,
      ),
    ).toBe(false);
    await booth.hover();
    await expect(preview).toHaveCount(0);
    await booth.tap();
    await expect(full.locator(".map-company-panel")).toBeVisible();
    await expect(preview).toHaveCount(0);
    await expect(booth).toHaveAccessibleName("午前 ブース 1 架空あおばソフト");
  });
});

test("A map booth uses selected, assigned, and saved backgrounds in that order", async ({
  page,
}) => {
  await page.route("**/api/bookmarks", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { company_ids: ["AM-1", "AM-2"] },
    });
  });
  await page.emulateMedia({ colorScheme: "light" });
  await login(page, "map-saved", "/map/?session=AM&focus=AM-1", false);
  await chooseRoster(page, 9);
  const map = page.locator(".venue-map");
  const assigned = map.getByRole("button", { name: /午前 ブース 1 / });
  const saved = map.getByRole("button", { name: /午前 ブース 2 / });
  await expect(assigned).toHaveAttribute("data-assigned", "true");
  await expect(assigned).toHaveAttribute("data-saved", "true");
  await expect(assigned).toHaveAttribute("aria-pressed", "true");
  const marks = await assigned.evaluate((node) => {
    const triangle = getComputedStyle(node, "::before");
    const circle = getComputedStyle(node, "::after");
    return {
      triangle: triangle.clipPath,
      circle: circle.borderRadius,
      widths: [parseFloat(triangle.width), parseFloat(circle.width)],
    };
  });
  expect(marks.triangle).toContain("polygon");
  expect(marks.circle).toBe("50%");
  for (const width of marks.widths) expect(width).toBeGreaterThan(0);
  await expect(saved).toHaveAttribute("data-saved", "true");
  await expect(saved).not.toHaveAttribute("data-assigned", "true");
  const background = (booth: Locator) =>
    booth.evaluate((node) => getComputedStyle(node).backgroundColor);
  const blue = await background(assigned);
  const orange = await background(saved);
  expect(orange).not.toBe("rgba(0, 0, 0, 0)");
  expect(orange).not.toBe(blue);
  await expect(saved).toHaveCSS("border-color", "rgb(178, 89, 37)");
  await saved.click();
  await expect(assigned).toHaveCSS("border-color", "rgb(35, 123, 49)");
  const green = await background(assigned);
  expect(green).not.toBe("rgba(0, 0, 0, 0)");
  expect(green).not.toBe(blue);
  expect(green).not.toBe(orange);
  await expect(saved).toHaveCSS("background-color", blue);
  await expect(saved).toHaveCSS("border-color", "rgb(0, 145, 255)");
});

test("Fullscreen maps keep blue selection and a non-modal company panel while map controls remain interactive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "map", "/map/?session=AM&focus=AM-1");
  const full = page.locator('.venue-map[data-mode="fullscreen"]');
  const viewport = full.getByRole("region", {
    name: "操作できる会場マップ",
    exact: true,
  });
  const zoom = full.getByRole("button", {
    name: "マップの表示をリセット",
    exact: true,
  });
  await expect(zoom).toHaveText("");
  await expect(zoom.locator("svg")).toBeVisible();
  const first = full.getByRole("button", {
    name: "午前 ブース 1 架空あおばソフト",
    exact: true,
  });
  const second = full.getByRole("button", {
    name: "午前 ブース 2 架空いろは機械",
    exact: true,
  });
  await expect(first).toHaveAttribute("data-selected", "true");
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 100パーセント");
  await expect(first).toHaveAttribute("data-assigned", "true");
  const image = full.getByRole("img", { name: "検証1階マップ", exact: true });
  const selectedBackgrounds = new Map<string, string>();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    await expect(image).toBeVisible();
    const pixels = await renderedMapPixels(page, image);
    const otherBackground = await second.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    for (const channel of pixels.paper) {
      if (colorScheme === "dark") expect(channel).toBeLessThan(60);
      else expect(channel).toBeGreaterThan(245);
    }
    expect(
      mapPixelContrast(pixels.selectedFill, pixels.selectedNumeral),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      mapPixelContrast(pixels.otherFill, pixels.otherNumeral),
    ).toBeGreaterThanOrEqual(4.5);
    const viewportBackground = await viewport.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    if (colorScheme === "dark")
      expect(viewportBackground).not.toBe("rgb(255, 255, 255)");
    else expect(viewportBackground).toBe("rgb(255, 255, 255)");
    await first.hover();
    const selectedStyle = await first.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        border: style.borderColor,
        outline: style.outlineStyle,
        shadow: style.boxShadow,
        background: style.backgroundColor,
      };
    });
    expect(selectedStyle.border).toBe("rgb(0, 145, 255)");
    expect(selectedStyle.outline).toBe("none");
    expect(selectedStyle.shadow).toBe("none");
    expect(selectedStyle.background).not.toBe("rgba(0, 0, 0, 0)");
    selectedBackgrounds.set(colorScheme, selectedStyle.background);
    await second.hover();
    await expect(second).toHaveCSS("background-color", otherBackground);
    expect((await renderedMapPixels(page, image)).otherNumeral).toEqual(
      pixels.otherNumeral,
    );
  }
  await page.emulateMedia({ colorScheme: "light" });
  const preview = full.getByRole("status", {
    name: "ポイント中の企業",
    exact: true,
  });
  const selectionURL = page.url();
  await first.hover();
  await expect(preview).toContainText("架空あおばソフト");
  await second.hover();
  await expect(preview).toContainText("架空いろは機械");
  await expect(preview).not.toContainText("架空あおばソフト");
  await expect(first).toHaveAttribute("data-selected", "true");
  expect(page.url()).toBe(selectionURL);
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 100パーセント");
  await zoom.hover();
  await expect(preview).toHaveCount(0);
  expect(await image.evaluate((node) => getComputedStyle(node).opacity)).toBe(
    "1",
  );
  await expect(full.locator(".venue-map-search-icon svg")).toBeVisible();
  await expect(
    full.getByRole("searchbox", { name: "名前・ブース番号", exact: true }),
  ).toBeVisible();
  const zoomInBounds = requireValue(
    await full
      .getByRole("button", { name: "マップを拡大", exact: true })
      .boundingBox(),
  );
  expect(zoomInBounds.width).toBeLessThanOrEqual(40);
  expect(zoomInBounds.height).toBeLessThanOrEqual(40);
  const canvas = full.locator(".venue-map-canvas");
  const initialCanvasWidth = requireValue(await canvas.boundingBox()).width;
  const area = requireValue(await viewport.boundingBox());
  expect(area.x).toBe(0);
  const header = page.getByRole("banner");
  await expect(header).toBeVisible();
  await expect(nav(page, "マップ")).toHaveAttribute("aria-current", "page");
  const headerBounds = requireValue(await header.boundingBox());
  expect(area.y).toBeCloseTo(headerBounds.y + headerBounds.height, 0);
  expect(area.width).toBe(requireValue(page.viewportSize()).width);
  expect(area.y + area.height).toBeCloseTo(
    requireValue(page.viewportSize()).height,
    0,
  );
  for (let step = 0; step < 3; step++)
    await full
      .getByRole("button", { name: "マップを拡大", exact: true })
      .click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  expect(requireValue(await canvas.boundingBox()).width).toBeCloseTo(
    initialCanvasWidth * 1.75,
    0,
  );
  await first.click();
  let panel = page.getByRole("region", {
    name: "架空あおばソフト",
    exact: true,
  });
  await expect(panel).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(first).toBeFocused();
  const side = requireValue(await panel.boundingBox());
  expect(side.x).toBeGreaterThan(1440 / 2);
  expect(side.x + side.width).toBeLessThanOrEqual(1440);
  expect(new URL(page.url()).searchParams.get("company")).toBe("AM-1");
  const openPanelURL = page.url();
  await second.hover();
  await expect(preview).toContainText("架空いろは機械");
  await expect(panel).toBeVisible();
  await expect(first).toHaveAttribute("data-selected", "true");
  expect(page.url()).toBe(openPanelURL);
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  await zoom.hover();
  await expect(preview).toHaveCount(0);
  await full.getByRole("button", { name: "マップを拡大", exact: true }).click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 200パーセント");
  await expect(panel).toBeVisible();
  await full.getByRole("button", { name: "マップを縮小", exact: true }).click();
  await openAccount(page);
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await second.focus();
  await page.keyboard.press("Enter");
  panel = page.getByRole("region", { name: "架空いろは機械", exact: true });
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("heading", { name: "架空いろは機械", exact: true }),
  ).toBeFocused();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const selectedBackground = requireValue(
      selectedBackgrounds.get(colorScheme),
    );
    const assignedBackground = await first.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    await expect(first).toHaveCSS("border-color", "rgb(35, 123, 49)");
    expect(assignedBackground).not.toBe("rgba(0, 0, 0, 0)");
    expect(assignedBackground).not.toBe(selectedBackground);
    await expect(second).toHaveCSS("border-color", "rgb(0, 145, 255)");
    await expect(second).toHaveCSS("background-color", selectedBackground);
  }
  await page.emulateMedia({ colorScheme: "light" });
  expect(new URL(page.url()).searchParams.get("focus")).toBe("AM-2");
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  await panel
    .getByRole("heading", { name: "架空いろは機械", exact: true })
    .focus();
  await page.keyboard.press("Escape");
  await expect(panel).not.toBeVisible();
  await expect(second).toBeFocused();
  await first.focus();
  await page.keyboard.press("Enter");
  panel = page.getByRole("region", { name: "架空あおばソフト", exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  const bottom = requireValue(await panel.boundingBox());
  expect(bottom.x).toBeGreaterThanOrEqual(0);
  expect(bottom.x + bottom.width).toBeLessThanOrEqual(390);
  expect(bottom.y).toBeGreaterThan(844 * 0.4);
  const mobileNavigation = page.getByRole("navigation", {
    name: "モバイルナビゲーション",
  });
  await expect(mobileNavigation).toBeVisible();
  await expect(
    mobileNavigation.getByRole("link", { name: "マップ", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const navigationBounds = requireValue(await mobileNavigation.boundingBox());
  const mobileMap = requireValue(await viewport.boundingBox());
  const mobileHeader = requireValue(await header.boundingBox());
  expect(mobileMap.y).toBeCloseTo(mobileHeader.y + mobileHeader.height, 0);
  expect(mobileMap.y + mobileMap.height).toBeCloseTo(navigationBounds.y, 0);
  expect(bottom.y + bottom.height).toBeLessThanOrEqual(navigationBounds.y);
  expect(bottom.y + bottom.height).toBeGreaterThan(navigationBounds.y - 20);
  await full.getByRole("button", { name: "マップを拡大", exact: true }).click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 200パーセント");
  await expect(panel).toBeVisible();
  await full.getByRole("button", { name: "マップを縮小", exact: true }).click();
  await page.setViewportSize({ width: 844, height: 390 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const mapBounds = requireValue(await viewport.boundingBox());
    const landscapeHeader = requireValue(await header.boundingBox());
    const landscapeNav = requireValue(await mobileNavigation.boundingBox());
    const landscapePanel = requireValue(await panel.boundingBox());
    expect(mapBounds.y).toBeCloseTo(
      landscapeHeader.y + landscapeHeader.height,
      0,
    );
    expect(mapBounds.y + mapBounds.height).toBeCloseTo(landscapeNav.y, 0);
    expect(landscapePanel.y).toBeGreaterThanOrEqual(mapBounds.y);
    expect(landscapePanel.y + landscapePanel.height).toBeLessThanOrEqual(
      landscapeNav.y,
    );
    for (const name of [
      "マップを拡大",
      "マップの表示をリセット",
      "マップを縮小",
      "検証1階マップ",
      "検証2階マップ",
    ]) {
      const control = full.getByRole("button", { name, exact: true });
      const bounds = requireValue(await control.boundingBox());
      expect(bounds.x).toBeGreaterThanOrEqual(mapBounds.x);
      expect(bounds.y).toBeGreaterThanOrEqual(mapBounds.y);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(
        mapBounds.x + mapBounds.width,
      );
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(landscapePanel.y);
      expect(
        await control.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return node.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          );
        }),
      ).toBe(true);
    }
    await full
      .getByRole("button", { name: "マップを拡大", exact: true })
      .click();
    await expect(zoom).toHaveAccessibleDescription("現在の倍率 200パーセント");
    await full
      .getByRole("button", { name: "マップを縮小", exact: true })
      .click();
    await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
    await expect(panel).toBeVisible();
  }
  await page.emulateMedia({ colorScheme: "light" });
  await panel
    .getByRole("button", { name: "企業情報を閉じる", exact: true })
    .click();
  await page.setViewportSize({ width: 320, height: 900 });
  expect(new URL(page.url()).searchParams.get("focus")).toBe("AM-1");
  expect(new URL(page.url()).searchParams.has("company")).toBe(false);
  for (const name of ["検証2階マップ", "検証1階マップ"]) {
    const floor = full.getByRole("button", { name, exact: true });
    expect(
      await floor.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return node.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ),
        );
      }),
    ).toBe(true);
    await floor.click();
    await expect(full.getByRole("img", { name, exact: true })).toBeVisible();
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await full.getByRole("button", { name: /^表示中の一覧/ }).click();
  const landscapeResults = full.getByRole("region", {
    name: "表示中の一覧",
    exact: true,
  });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const sheetBounds = requireValue(await landscapeResults.boundingBox());
    const mapBounds = requireValue(await viewport.boundingBox());
    expect(sheetBounds.y).toBeGreaterThanOrEqual(mapBounds.y);
    expect(sheetBounds.y + sheetBounds.height).toBeLessThanOrEqual(
      mapBounds.y + mapBounds.height,
    );
    for (const control of [
      landscapeResults.getByRole("button", {
        name: "ブース 1 架空あおばソフト",
        exact: true,
      }),
      landscapeResults.getByRole("button", { name: "閉じる", exact: true }),
    ]) {
      await expect(control).toBeVisible();
      const bounds = requireValue(await control.boundingBox());
      expect(bounds.y).toBeGreaterThanOrEqual(sheetBounds.y);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(
        sheetBounds.y + sheetBounds.height,
      );
      expect(
        await control.evaluate((node) => {
          const rect = node.getBoundingClientRect();
          return node.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          );
        }),
      ).toBe(true);
    }
    await test.info().attach(`landscape-map-results-${colorScheme}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }
  await page.emulateMedia({ colorScheme: "light" });
  await full
    .getByRole("button", { name: "検証2階マップ", exact: true })
    .click();
  await expect(
    full.getByRole("img", { name: "検証2階マップ", exact: true }),
  ).toBeVisible();
  await expect(landscapeResults).toBeVisible();
  await full
    .getByRole("button", { name: "検証1階マップ", exact: true })
    .click();
  await landscapeResults
    .getByRole("button", { name: "閉じる", exact: true })
    .click();
  await expect(landscapeResults).not.toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  await full.getByRole("button", { name: /^表示中の一覧/ }).click();
  const results = full.getByRole("region", {
    name: "表示中の一覧",
    exact: true,
  });
  await expect(results).toBeVisible();
  const floorControls = full.locator(".venue-map-floors");
  const floorsBounds = requireValue(await floorControls.boundingBox());
  const resultBounds = requireValue(await results.boundingBox());
  const intersects =
    floorsBounds.x < resultBounds.x + resultBounds.width &&
    floorsBounds.x + floorsBounds.width > resultBounds.x &&
    floorsBounds.y < resultBounds.y + resultBounds.height &&
    floorsBounds.y + floorsBounds.height > resultBounds.y;
  expect(intersects).toBe(false);
  expect(floorsBounds.x + floorsBounds.width).toBeGreaterThan(1440 - 40);
  expect(
    await floorControls
      .getByRole("button")
      .first()
      .evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return node.contains(
          document.elementFromPoint(
            rect.x + rect.width / 2,
            rect.y + rect.height / 2,
          ),
        );
      }),
  ).toBe(true);
  await results
    .getByRole("button", { name: "ブース 2 架空いろは機械", exact: true })
    .click();
  const secondDialog = page.getByRole("region", {
    name: "架空いろは機械",
    exact: true,
  });
  await expect(secondDialog).toBeVisible();
  await secondDialog
    .getByRole("button", { name: "企業情報を閉じる", exact: true })
    .click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  await full.getByRole("button", { name: "絞り込み", exact: true }).click();
  const industry = full.getByRole("group", { name: "業種", exact: true });
  await industryChip(
    industry.getByRole("button", { name: "情報処理", exact: true }),
    true,
  );
  await industryChip(
    industry.getByRole("button", { name: "機械", exact: true }),
    true,
  );
  await expect(first).toBeEnabled();

  await expect(second).toBeEnabled();
  await industryChip(
    industry.getByRole("button", { name: "情報処理", exact: true }),
    false,
  );
  await expect(first).toBeDisabled();
  await expect(second).toBeEnabled();
  await industryChip(
    industry.getByRole("button", { name: "機械", exact: true }),
    false,
  );
  await page.getByLabel("名前・ブース番号", { exact: true }).fill("いろは");
  await expect(first).toHaveAttribute("data-match", "false");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const channels = await first.evaluate((node) => {
      // Canvas normalizes rgb(), color(srgb ...), and color-mix() into bytes.
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      if (!context)
        throw new Error("Canvas color sampling requires a 2D context");
      context.fillStyle = getComputedStyle(node).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    });
    expect(channels[3] / 255).toBeCloseTo(0.8, 1);
    for (const channel of channels.slice(0, 3)) {
      if (colorScheme === "dark") expect(channel).toBeLessThan(60);
      else expect(channel).toBeGreaterThan(245);
    }
  }
  await page.emulateMedia({ colorScheme: "light" });
  await second.click();
  await expect(
    page.getByRole("region", { name: "架空いろは機械", exact: true }),
  ).toBeVisible();
  await secondDialog
    .getByRole("button", { name: "企業情報を閉じる", exact: true })
    .click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  await page.getByLabel("名前・ブース番号", { exact: true }).fill("");
  await full.getByRole("button", { name: "絞り込み", exact: true }).click();
  await full.getByRole("radio", { name: "午後の部", exact: true }).click();
  await full
    .getByRole("button", { name: "午後 ブース 1 架空みらい建設", exact: true })
    .click();
  await page
    .getByRole("region", { name: "架空みらい建設", exact: true })
    .getByRole("button", { name: "企業情報を閉じる", exact: true })
    .click();
  await expect(zoom).toHaveAccessibleDescription("現在の倍率 175パーセント");
  const booth = full.getByRole("button", {
    name: "午後 ブース 1 架空みらい建設",
    exact: true,
  });
  await booth.scrollIntoViewIfNeeded();
  const boothBounds = requireValue(await booth.boundingBox());
  const viewportBounds = requireValue(await viewport.boundingBox());
  const startX = Math.max(
    viewportBounds.x + 130,
    Math.min(
      boothBounds.x + boothBounds.width / 2,
      viewportBounds.x + viewportBounds.width - 30,
    ),
  );
  const startY = Math.max(
    viewportBounds.y + 130,
    Math.min(
      boothBounds.y + boothBounds.height / 2,
      viewportBounds.y + viewportBounds.height - 100,
    ),
  );
  const before = await viewport.evaluate((node) => node.scrollLeft);
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX - 100, startY, { steps: 10 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() => viewport.evaluate((node) => node.scrollLeft))
    .toBeGreaterThan(before);
  const client = await page.context().newCDPSession(page);
  const center = {
    x: viewportBounds.x + viewportBounds.width / 2,
    y: viewportBounds.y + viewportBounds.height / 2,
  };
  const zoomBeforePinch = await zoom.getAttribute("aria-description");
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [
      { id: 1, x: center.x - 35, y: center.y },
      { id: 2, x: center.x + 35, y: center.y },
    ],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [
      { id: 1, x: center.x - 70, y: center.y },
      { id: 2, x: center.x + 70, y: center.y },
    ],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await client.detach();
  await expect(zoom).not.toHaveAttribute(
    "aria-description",
    requireValue(zoomBeforePinch),
  );
  await full
    .getByRole("button", { name: "検証2階マップ", exact: true })
    .click();
  await expect(
    full.getByRole("img", { name: "検証2階マップ", exact: true }),
  ).toBeVisible();
  await expect(full.locator(".venue-map-booth")).toHaveCount(0);
  await page.getByRole("link", { name: "探す", exact: true }).first().click();
  await expect(
    page.getByRole("heading", { name: "探す", exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/search/");
});

test("Private R2 presigned PDFs work without cookies and expire independently of login", async ({
  page,
  request,
}) => {
  await login(page, "documents", "/documents/");
  const { signed, appURL } = await captureCurrentPDF(page, () =>
    page.getByRole("button", { name: "検証用ガイドPDF", exact: true }).click(),
  );
  expect(signed.origin).toBe(OBJECTS);
  expect(signed.searchParams.get("X-Amz-Algorithm")).toBe("AWS4-HMAC-SHA256");
  expect(signed.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
  expect(Number(signed.searchParams.get("X-Amz-Expires"))).toBeGreaterThan(0);
  expect(Number(signed.searchParams.get("X-Amz-Expires"))).toBeLessThanOrEqual(
    300,
  );
  expect((await request.storageState()).cookies).toEqual([]);
  const document = await request.get(signed.href);
  expect(document.status()).toBe(200);
  expect(document.headers()["content-type"]).toBe("application/pdf");
  expect(document.headers()["cache-control"]).toBe("no-store");
  expect((await document.body()).toString().startsWith("%PDF-1.4")).toBe(true);
  const range = await request.get(signed.href, {
    headers: { Range: "bytes=0-3" },
  });
  expect(range.status()).toBe(206);
  expect((await range.body()).toString()).toBe("%PDF");
  const tampered = new URL(signed);
  tampered.searchParams.set("X-Amz-Signature", "0".repeat(64));
  expect((await request.get(tampered.href)).status()).toBe(403);
  const wrongDocument = new URL(signed);
  wrongDocument.pathname = `/${BUCKET}/floor-a.png`;
  expect((await request.get(wrongDocument.href)).status()).toBe(403);
  expect(
    (await request.get(new URL(signed.pathname, signed.origin).href)).status(),
  ).toBe(403);
  await returnToApplication(page, appURL);
  const loggedOut = page.waitForResponse(
    (response) =>
      response.url() === `${API}/auth/logout` &&
      response.request().method() === "POST",
  );
  await accountAction(page, "ログアウト");
  await expect(
    page.getByRole("button", { name: "学校のメールアドレスでログイン" }),
  ).toBeVisible();
  // R2 validates its signature, not the user's current session. Already-issued
  // links remain bearer capabilities until their bounded expiry; new issuance fails.
  expect((await loggedOut).status()).toBe(204);
  await expectPublicPreview(page);
  expect((await request.get(signed.href)).status()).toBe(200);
  expect(
    (await page.request.get(`${API}/api/documents/guide/url`)).status(),
  ).toBe(401);
});

test("Saved companies and roster preferences remain isolated by identity", async ({
  page,
}) => {
  await login(page, "bob", "/search/");
  await page.getByLabel("気になるのみ", { exact: true }).locator("..").click();
  await expect(
    page.getByRole("heading", { name: "条件に合う企業が見つかりません" }),
  ).toBeVisible();
  expect(
    (await (await page.request.get(`${API}/api/preferences`)).json())
      .roster_number,
  ).toBe(7);
  await page.getByRole("button", { name: "条件をリセット" }).click();
  await page
    .getByRole("button", {
      name: "架空あおばソフトを気になるに追加",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "架空あおばソフトを気になるから解除",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await page
    .getByRole("button", {
      name: "架空あおばソフトを気になるから解除",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", {
      name: "架空あおばソフトを気になるに追加",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "false");
});

test("Identity outages fail closed, then revoked sessions offer reauthentication", async ({
  page,
  request,
}) => {
  await login(page, "outage");
  const preparation = page.getByRole("status", {
    name: "オフライン用データ",
    exact: true,
  });
  // Let authenticated background signing settle so each injected failure is
  // observed by the foreground request this case intends to exercise.
  await expect(preparation).toHaveAttribute(
    "data-state",
    /^(ready|partial|unavailable)$/,
  );
  await request.post(`${ISSUER}/__test/outage?enabled=1`);
  try {
    await page.reload();
    await expect(
      page.getByRole("button", { name: "もう一度接続する" }),
    ).toBeVisible();
    // An identity-service outage keeps authentication unresolved. The public
    // sample starts only after a confirmed signed-out response.
    await assertCompanyCount(page, 0);
  } finally {
    await request.post(`${ISSUER}/__test/outage?enabled=0`);
  }
  await page.getByRole("button", { name: "もう一度接続する" }).click();
  await assertCompanyCount(page, 4);
  await expect(preparation).toHaveAttribute(
    "data-state",
    /^(ready|partial|unavailable)$/,
  );
  await request.post(`${ISSUER}/__test/revoke?subject=outage`);
  const revoked = page.waitForResponse(
    (response) =>
      response.url() === `${API}/api/bookmarks/AM-2` &&
      response.request().method() === "PUT",
  );
  await page
    .getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    })
    .click();
  expect((await revoked).status()).toBe(401);
  await expect(
    page.getByRole("button", { name: "学校のメールアドレスでログイン" }),
  ).toBeVisible();
  await expectPublicPreview(page);
  await expect(
    page.locator(".welcome-action").getByRole("alert"),
  ).toContainText("ログインの有効期限が切れました");
  await login(page, "outage");
  await assertCompanyCount(page, 4);
});

test("Small screens use fixed icon links while large-screen navigation stays in the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "mobile", "/");
  const mobile = page.getByRole("navigation", {
    name: "モバイルナビゲーション",
  });
  await expect(mobile).toBeVisible();
  expect(
    requireValue(await page.getByRole("banner").boundingBox()).height,
  ).toBeLessThanOrEqual(60);
  const current = mobile.getByRole("link", { name: "ホーム", exact: true });
  await expect(current).toHaveAttribute("aria-current", "page");
  await expect(current.locator("svg")).toHaveAttribute("data-filled", "true");
  expect(
    await current
      .locator("svg")
      .evaluate((node) =>
        [...node.querySelectorAll("path,circle,rect")].some(
          (shape) => getComputedStyle(shape).fill !== "none",
        ),
      ),
  ).toBe(true);
  expect(
    await current.evaluate((node) => {
      const item = node.closest("li");
      if (!item)
        throw new Error("Expected the navigation link inside a list item");
      const style = getComputedStyle(item, "::before");
      return (
        style.content !== "none" &&
        style.display !== "none" &&
        parseFloat(style.height) > 0
      );
    }),
  ).toBe(false);
  expect(
    await mobile
      .getByRole("link", { name: "探す", exact: true })
      .locator("svg")
      .getAttribute("data-filled"),
  ).not.toBe("true");
  expect(await mobile.evaluate((node) => getComputedStyle(node).position)).toBe(
    "fixed",
  );
  for (const [label, path] of Object.entries({
    ホーム: "/",
    探す: "/search/",
    予定: "/schedule/",
    マップ: "/map/",
    気になる: "/favorites/",
  })) {
    const link = mobile.getByRole("link", { name: label, exact: true });
    expect(
      new URL((await link.getAttribute("href")) || "", "http://127.0.0.1:3300")
        .pathname,
    ).toBe(path);
    expect(
      new URL(
        (await link.getAttribute("href")) || "",
        "http://127.0.0.1:3300",
      ).searchParams.has("view"),
    ).toBe(false);
    await expect(link.locator("svg").first()).toBeVisible();
  }
  await mobile.getByRole("link", { name: "探す", exact: true }).click();
  await expect(
    mobile.getByRole("link", { name: "探す", exact: true }).locator("svg"),
  ).toHaveAttribute("data-filled", "true");
  expect(
    await mobile
      .getByRole("link", { name: "ホーム", exact: true })
      .locator("svg")
      .getAttribute("data-filled"),
  ).not.toBe("true");
  await verifyLongIndustryFits(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await expect
    .poll(() => page.locator("body").evaluate((body) => body.scrollWidth))
    .toBeLessThanOrEqual(320);
  await mobile.getByRole("link", { name: "マップ", exact: true }).click();
  await expect(
    page.getByRole("img", { name: "検証1階マップ", exact: true }),
  ).toBeVisible();
  const canvas = page
    .locator('.venue-map[data-mode="fullscreen"]')
    .getByRole("region", { name: "操作できる会場マップ", exact: true });
  const bounds = requireValue(await canvas.boundingBox());
  expect(bounds.width).toBe(320);
  const mapHeader = requireValue(await page.getByRole("banner").boundingBox());
  const mapNavigation = requireValue(await mobile.boundingBox());
  expect(bounds.y).toBeCloseTo(mapHeader.y + mapHeader.height, 0);
  expect(bounds.y + bounds.height).toBeCloseTo(mapNavigation.y, 0);
  await expect(mobile).toBeVisible();
  await mobile.getByRole("link", { name: "ホーム", exact: true }).click();
  await mobile.getByRole("link", { name: "気になる", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "指定企業", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(mobile).not.toBeVisible();
  const desktop = page.getByRole("navigation", {
    name: "メインナビゲーション",
  });
  await expect(desktop).toBeVisible();
  expect(
    requireValue(await page.getByRole("banner").boundingBox()).height,
  ).toBeLessThanOrEqual(64);
  const selected = desktop.getByRole("link", {
    name: "気になる",
    exact: false,
  });
  await expect(selected).toHaveAttribute("aria-current", "page");
  expect(
    await selected.evaluate((node) => {
      const item = node.closest("li");
      if (!item)
        throw new Error("Expected the navigation link inside a list item");
      return parseFloat(getComputedStyle(item).borderBottomWidth);
    }),
  ).toBe(0);
  expect(
    await desktop.evaluate((node) => Boolean(node.closest("header"))),
  ).toBe(true);
  await expect(page.locator("aside")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(
    "掲載情報は配布資料をもとにしています。",
  );
});

function contrastRatio(foreground: string, background: string) {
  const luminance = (color: string) => {
    const values = color
      .match(/[\d.]+/g)
      ?.slice(0, 3)
      .map(Number);
    if (values?.length !== 3)
      throw Error(`Unsupported computed color: ${color}`);
    const linear = values.map((value) => {
      const channel = value / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const a = luminance(foreground),
    b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function renderedForegroundContrast(
  element: Locator,
  part: "text" | "placeholder" | "border" = "text",
) {
  const colors = await element.evaluate((node, part) => {
    // Normalize computed CSS colors (including color(srgb ...)) using Canvas's
    // color parser. These are style colors, not sampled screenshot pixels.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Canvas color sampling requires a 2D context");
    const rgba = (color: string) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      const values = context.getImageData(0, 0, 1, 1).data;
      return [values[0], values[1], values[2], values[3] / 255];
    };
    const ancestors: Element[] = [];
    for (
      let current: Element | null = node;
      current;
      current = current.parentElement
    )
      ancestors.unshift(current);
    let background = [255, 255, 255];
    for (const ancestor of ancestors) {
      const layer = rgba(getComputedStyle(ancestor).backgroundColor);
      background = background.map(
        (channel, index) => layer[index] * layer[3] + channel * (1 - layer[3]),
      );
    }
    const style = getComputedStyle(
      node,
      part === "placeholder" ? "::placeholder" : null,
    );
    const foreground = rgba(
      part === "border" ? style.borderTopColor : style.color,
    );
    foreground[3] *= Number(style.opacity);
    const visibleForeground = background.map(
      (channel, index) =>
        foreground[index] * foreground[3] + channel * (1 - foreground[3]),
    );
    return {
      foreground: `rgb(${visibleForeground.join(", ")})`,
      background: `rgb(${background.join(", ")})`,
    };
  }, part);
  return contrastRatio(colors.foreground, colors.background);
}

test("The home starts with tasks and explainable recommendations across readable responsive themes", async ({
  page,
}, info) => {
  await login(page, "home", "/", false);
  if (!(await rosterDialog(page).isVisible()))
    await accountAction(page, "名簿番号の設定");
  await chooseRoster(page, 9);
  await resetInterests(page, []);
  const surveyGroup = page.getByRole("region", {
    name: "アンケート",
    exact: true,
  });
  const surveyHeading = surveyGroup.getByRole("heading", {
    name: "アンケート",
    level: 3,
  });
  const surveyToggle = surveyGroup.getByRole("button", {
    name: /見学アンケート/,
  });
  await expect(surveyHeading.getByRole("button")).toHaveCount(0);
  expect(
    await surveyHeading.evaluate((heading) => {
      const button = heading
        .closest("section")
        ?.querySelector(".home-surveys-heading > button");
      return (
        button &&
        heading.compareDocumentPosition(button) &
          Node.DOCUMENT_POSITION_FOLLOWING
      );
    }),
  ).toBeTruthy();
  await expect(surveyToggle).toHaveAttribute("aria-expanded", "false");
  await surveyToggle.focus();
  await surveyToggle.press("Enter");
  await expect(surveyGroup.getByRole("checkbox")).toHaveCount(8);
  await surveyToggle.press("Space");
  await expect(surveyToggle).toHaveAttribute("aria-expanded", "false");
  await expect(surveyGroup.getByRole("checkbox")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  for (const viewport of [
    { width: 320, height: 844 },
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    let lightBackground = "";
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(
        page.getByRole("heading", { name: "ホーム", level: 1 }),
      ).toBeVisible();
      const tasks = page.getByRole("region", { name: "やること", exact: true });
      const assignments = page.getByRole("region", { name: "指定企業の見学" });
      const recommendations = page.getByRole("region", {
        name: "おすすめ",
        exact: true,
      });
      await expect(surveyHeading).toBeVisible();
      const surveyHeadingBox = requireValue(await surveyHeading.boundingBox());
      const surveyToggleBox = requireValue(await surveyToggle.boundingBox());
      expect(surveyHeadingBox.y + surveyHeadingBox.height).toBeLessThanOrEqual(
        surveyToggleBox.y,
      );
      await expect(
        homeTask(page, "overall-survey").getByRole("heading", {
          name: "全体アンケートに回答",
          level: 3,
        }),
      ).toBeVisible();
      await expect(
        homeTask(page, "sheet-submission").getByRole("heading", {
          name: "見学シートを提出",
          level: 3,
        }),
      ).toBeVisible();
      await expect(
        homeTask(page, "assigned-visit-1").getByRole("link", {
          name: "架空あおばソフト",
          exact: true,
        }),
      ).toBeVisible();
      await expect(assignments.getByRole("checkbox")).toHaveCount(0);
      await expect(tasks.getByText(/\d+\/\d+/)).toHaveCount(0);
      await expect(page.getByRole("searchbox")).toHaveCount(0);
      await expect(page.getByRole("combobox")).toHaveCount(0);
      const firstTask = tasks.locator(".home-task-row").first();
      const bounds = requireValue(await firstTask.boundingBox());
      expect(surveyToggleBox.y).toBeLessThan(350);
      expect(bounds.y + bounds.height).toBeLessThan(viewport.height - 70);
      const sheet = homeTask(page, "sheet-submission");
      const checkbox = sheet.getByRole("checkbox");
      const glyph = sheet.locator(".home-task-check");
      await expect(checkbox).not.toBeChecked();
      const target = requireValue(await checkbox.boundingBox());
      expect(target.width).toBeGreaterThanOrEqual(24);
      expect(target.height).toBeGreaterThanOrEqual(44);
      const glyphBox = requireValue(await glyph.boundingBox());
      const titleBox = requireValue(
        await sheet.getByRole("heading").boundingBox(),
      );
      const surveyIconBox = requireValue(
        await surveyToggle.locator("svg").boundingBox(),
      );
      const surveyTitleBox = requireValue(
        await surveyToggle.getByText("見学アンケート").boundingBox(),
      );
      expect(glyphBox.x).toBeCloseTo(surveyIconBox.x);
      expect(titleBox.x).toBeCloseTo(surveyTitleBox.x);
      const gap = titleBox.x - (glyphBox.x + glyphBox.width);
      expect(gap).toBeGreaterThanOrEqual(8);
      expect(gap).toBeLessThanOrEqual(12);
      expect(await renderedForegroundContrast(glyph)).toBeGreaterThanOrEqual(3);
      await expect(recommendations.locator(".home-recommendation")).toHaveCount(
        2,
      );
      await expect(recommendations).not.toContainText("架空あおばソフト");
      await expect(recommendations).not.toContainText("架空みらい建設");
      await expect(recommendations).toContainText("電子制御に関連する業種");
      const colors = await page.locator("html").evaluate((node) => {
        const style = getComputedStyle(node);
        return { color: style.color, background: style.backgroundColor };
      });
      expect(
        contrastRatio(colors.color, colors.background),
      ).toBeGreaterThanOrEqual(4.5);
      if (colorScheme === "light") lightBackground = colors.background;
      else expect(colors.background).not.toBe(lightBackground);
      expect(
        await page.locator("body").evaluate((node) => node.scrollWidth),
      ).toBeLessThanOrEqual(viewport.width);
      await expectTextOnlyHover(
        page,
        assignments.locator(".home-task-main > a").first(),
      );
      await expectTextOnlyHover(
        page,
        recommendations.locator(".home-recommendation-heading h3 > a").first(),
      );
      await page.evaluate(() =>
        window.scrollTo({ top: 0, behavior: "instant" }),
      );
      const screenshot = info.outputPath(
        `home-${viewport.width}-${colorScheme}.png`,
      );
      await page.screenshot({ path: screenshot });
      await info.attach(`Home ${viewport.width}px ${colorScheme}`, {
        path: screenshot,
        contentType: "image/png",
      });
    }
  }
});

test("Home checks and native Taskly GraphQL share completion records and refresh live without navigation", async ({
  page,
  request,
}) => {
  await page.clock.install();
  const fixture = await tasklyFixture(request);
  const key = "overall-survey";
  const id = fixture.bindings[key];
  expect(
    (
      await tasklyOperation(
        request,
        fixture,
        "home",
        `mutation { uncompleteTask(id:${id}) }`,
      )
    ).uncompleteTask,
  ).toBe(true);
  await login(page, "home", "/");
  const checkbox = homeTask(page, key).getByRole("checkbox");
  await expect(checkbox).not.toBeChecked();
  await checkbox.press("Space");
  await expect(checkbox).toBeChecked();
  await expect(checkbox).toBeEnabled();
  await expect
    .poll(() => canonicalCompleted(request, fixture, "home", key))
    .toBe(true);
  expect(await canonicalCompleted(request, fixture, "home-other", key)).toBe(
    false,
  );
  await checkbox.press("Space");
  await expect(checkbox).toBeEnabled();
  await expect
    .poll(() => canonicalCompleted(request, fixture, "home", key))
    .toBe(false);
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });
  expect(
    (
      await tasklyOperation(
        request,
        fixture,
        "home",
        `mutation { completeTask(id:${id}) }`,
      )
    ).completeTask,
  ).toBe(true);
  // Only the browser clock advances. The real Go APIs and MySQL stay live;
  // the dashboard's regular background refresh observes the external write.
  await page.clock.fastForward(30_001);
  await expect(checkbox).toBeChecked();
  expect(navigations).toBe(0);
  expect(new URL(page.url()).pathname).toBe("/");
  expect(
    (
      await tasklyOperation(
        request,
        fixture,
        "home",
        `mutation { uncompleteTask(id:${id}) }`,
      )
    ).uncompleteTask,
  ).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(checkbox).not.toBeChecked();
  expect(navigations).toBe(0);
});

test("Home task changes are optimistic and a failed write restores the canonical state", async ({
  page,
  request,
}) => {
  const fixture = await tasklyFixture(request);
  const key = "overall-survey";
  expect(
    (
      await tasklyOperation(
        request,
        fixture,
        "home-failure",
        `mutation { uncompleteTask(id:${fixture.bindings[key]}) }`,
      )
    ).uncompleteTask,
  ).toBe(true);
  await login(page, "home-failure", "/");
  const checkbox = homeTask(page, key).getByRole("checkbox");
  await expect(checkbox).not.toBeChecked();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const pending = new Promise<void>((resolve) => {
    started = resolve;
  });
  await page.route(`${API}/api/home/tasks/${key}`, async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    started();
    await gate;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "synthetic-write-failure" }),
    });
  });
  try {
    await checkbox.press("Space");
    await pending;
    await expect(checkbox).toBeChecked();
    await expect(checkbox).toBeDisabled();
    expect(
      await canonicalCompleted(request, fixture, "home-failure", key),
    ).toBe(false);
  } finally {
    release();
  }
  await expect(
    page
      .getByRole("region", { name: "やること", exact: true })
      .getByRole("alert"),
  ).toContainText("完了状態を更新できませんでした");
  await expect(checkbox).not.toBeChecked();
  expect(await canonicalCompleted(request, fixture, "home-failure", key)).toBe(
    false,
  );
  await page.unroute(`${API}/api/home/tasks/${key}`);
  await page.getByRole("button", { name: "再読み込み", exact: true }).click();
  await expect(checkbox).toBeEnabled();
  await checkbox.press("Space");
  await expect(checkbox).toBeEnabled();
  await expect
    .poll(() => canonicalCompleted(request, fixture, "home-failure", key))
    .toBe(true);
  await checkbox.press("Space");
  await expect(checkbox).toBeEnabled();
});

test("Opening survey forms never completes tasks and the signed report link opens physical PDF page25", async ({
  page,
  request,
  context,
}) => {
  const fixture = await tasklyFixture(request);
  await login(page, "home", "/");
  let writes = 0;
  page.on("request", (req) => {
    if (req.method() === "PUT" && req.url().includes("/api/home/tasks/"))
      writes++;
  });
  await context.route("https://forms.example.test/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<h1>Synthetic survey only</h1>",
    }),
  );
  const overall = homeTask(page, "overall-survey");
  await expect(overall.getByRole("checkbox")).not.toBeChecked();
  const formOpened = context.waitForEvent("page");
  await overall.getByRole("link", { name: "回答する", exact: true }).click();
  const form = await formOpened;
  await expect(form).toHaveURL("https://forms.example.test/synthetic-overall");
  await form.close();
  await expect(overall.getByRole("checkbox")).not.toBeChecked();
  expect(
    await canonicalCompleted(request, fixture, "home", "overall-survey"),
  ).toBe(false);
  const surveyToggle = page.getByRole("button", { name: /^見学アンケート/ });
  await surveyToggle.click();
  await expect(
    page.locator("#home-survey-tasks").getByRole("checkbox"),
  ).toHaveCount(8);
  const firstSurvey = homeTask(page, "visit-survey-1");
  const visitOpened = context.waitForEvent("page");
  await firstSurvey
    .getByRole("link", { name: "回答する", exact: true })
    .click();
  const visit = await visitOpened;
  await expect(visit).toHaveURL("https://forms.example.test/synthetic-visit");
  await visit.close();
  await expect(firstSurvey.getByRole("checkbox")).not.toBeChecked();
  expect(
    await canonicalCompleted(request, fixture, "home", "visit-survey-1"),
  ).toBe(false);
  const sheet = homeTask(page, "sheet-submission");
  const { signed, appURL } = await captureCurrentPDF(page, () =>
    sheet.getByRole("button", { name: "資料を見る", exact: true }).click(),
  );
  expect(signed.hash).toBe("#page=25");
  expect(signed.origin).toBe(OBJECTS);
  expect(signed.pathname).toBe(`/${BUCKET}/guide.pdf`);
  expect(signed.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
  const anonymous = await request.get(signed.href);
  expect(anonymous.status()).toBe(200);
  expect(anonymous.headers()["content-type"]).toBe("application/pdf");
  const content = (await anonymous.body()).toString("latin1");
  expect(content.match(/\/Type \/Page\b/g)).toHaveLength(26);
  expect(content).toContain("Synthetic physical page 25");
  await returnToApplication(page, appURL);
  await expect(sheet.getByRole("checkbox")).not.toBeChecked();
  expect(
    await canonicalCompleted(request, fixture, "home", "sheet-submission"),
  ).toBe(false);
  expect(writes).toBe(0);
});

test("Home recommendation details, interest toggles and booth links preserve readable deep URLs", async ({
  page,
}) => {
  await login(page, "home", "/");
  const preferences = await (
    await page.request.get(`${API}/api/preferences`)
  ).json();
  if (preferences.roster_number !== 9) {
    await accountAction(page, "名簿番号の設定");
    await chooseRoster(page, 9);
  }
  expect(
    (
      await page.request.delete(`${API}/api/bookmarks/AM-2`, {
        headers: { Origin: "http://127.0.0.1:3300" },
      })
    ).status(),
  ).toBe(204);
  await page.reload();
  const recommendations = page.getByRole("region", {
    name: "おすすめ",
    exact: true,
  });
  await expect(recommendations.locator(".home-recommendation")).toHaveCount(2);
  const recommendation = recommendations
    .locator(".home-recommendation")
    .filter({ hasText: "架空いろは機械" });
  const companyLink = recommendation.getByRole("link", {
    name: "架空いろは機械",
    exact: true,
  });
  const companyURL = new URL(
    requireValue(await companyLink.getAttribute("href")),
    page.url(),
  );
  const remainingNames = (
    await recommendations.locator(".home-recommendation h3 a").allTextContents()
  ).filter((name) => name !== "架空いろは機械");
  const before = await (await page.request.get(`${API}/api/bookmarks`)).json();
  const saved = page.waitForResponse(
    (response) =>
      response.url() === `${API}/api/bookmarks/AM-2` &&
      response.request().method() === "PUT",
  );
  await recommendation
    .getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    })
    .click();
  // This fixture has only two unassigned companies, so no third candidate can
  // fill the vacancy. Check the live result before waiting for PUT or reloading.
  await expect(recommendation).toHaveCount(0);
  await expect(recommendations.locator(".home-recommendation")).toHaveCount(1);
  expect(
    await recommendations
      .locator(".home-recommendation h3 a")
      .allTextContents(),
  ).toEqual(remainingNames);
  await expect(nav(page, "気になる").locator(".saved-count")).toHaveText(
    String(before.company_ids.length + 1),
  );
  expect((await saved).status()).toBe(204);
  const persisted = await (
    await page.request.get(`${API}/api/bookmarks`)
  ).json();
  expect(persisted.company_ids).toContain("AM-2");
  await page.goto(companyURL.href);
  const dialog = page.getByRole("dialog", {
    name: "架空いろは機械",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const favorite = dialog.getByRole("button", {
    name: "架空いろは機械を気になるから解除",
    exact: true,
  });
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(favorite).toBeEnabled();
  expect(new URL(page.url()).pathname).toBe("/");
  expect(new URL(page.url()).searchParams.get("company")).toBe("AM-2");
  await page.reload();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await expect(recommendations.locator(".home-recommendation")).toHaveCount(1);
  await expect(
    recommendations.getByRole("link", { name: "架空いろは機械", exact: true }),
  ).toHaveCount(0);
  const assigned = homeTask(page, "assigned-visit-1");
  const booth = assigned.getByRole("link", { name: "ブース 1", exact: true });
  const target = new URL(
    requireValue(await booth.getAttribute("href")),
    page.url(),
  );
  expect(target.pathname).toBe("/map/");
  expect(target.searchParams.get("focus")).toBe("AM-1");
  expect(target.searchParams.get("session")).toBe("AM");
  await booth.click();
  await expect(
    page.locator('.venue-map-booth[data-selected="true"]'),
  ).toHaveAccessibleName("午前 ブース 1 架空あおばソフト");
  await nav(page, "ホーム").click();
  await expect(
    page.getByRole("heading", { name: "ホーム", level: 1 }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "おすすめ", exact: true })
    .getByRole("link", { name: "探す", exact: true })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === "/search/");
  await expect(page.getByRole("searchbox")).toBeVisible();
  await assertCompanyCount(page, 2);
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
});

test("Home API denies anonymous writes, forged origins and Taskly users without task access", async ({
  page,
  request,
}) => {
  expect((await request.get(`${API}/api/home`)).status()).toBe(401);
  expect(
    (
      await request.put(`${API}/api/home/tasks/overall-survey`, {
        headers: { Origin: "http://127.0.0.1:3300" },
        data: { completed: true },
      })
    ).status(),
  ).toBe(401);
  await login(page, "home-denied", "/");
  const denied = await page.request.get(`${API}/api/home`);
  expect(denied.status()).toBe(403);
  expect(await denied.json()).toEqual({ error: "taskly_forbidden" });
  await expect(
    page
      .getByRole("region", { name: "やること", exact: true })
      .getByRole("alert"),
  ).toContainText("やることを利用できません。");
  await expect(page.locator(".home-task-row")).toHaveCount(0);
  const update = await page.request.put(
    `${API}/api/home/tasks/overall-survey`,
    { headers: { Origin: "http://127.0.0.1:3300" }, data: { completed: true } },
  );
  expect(update.status()).toBe(403);
  expect(
    (
      await page.request.put(`${API}/api/home/tasks/overall-survey`, {
        headers: { Origin: "https://untrusted.example.test" },
        data: { completed: true },
      })
    ).status(),
  ).toBe(403);
  // Taskly's native route rejects the same denied identity independently.
  const fixture = await tasklyFixture(request);
  const native = await request.post(`${TASKLY}/graphql/`, {
    headers: { Authorization: `Bearer ${fixture.sessions["home-denied"]}` },
    data: {
      query: `mutation { completeTask(id:${fixture.bindings["overall-survey"]}) }`,
    },
  });
  const result = await native.json();
  expect(result.errors).toBeDefined();
  expect(result.data?.completeTask).not.toBe(true);
});

test("Account actions, interest labels and document guidance are available without crowding the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "menu");
  await expect(page.getByRole("contentinfo")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "規約とポリシー" }),
  ).toHaveCount(0);
  const trigger = page.getByRole("button", {
    name: "ユーザーメニュー",
    exact: true,
  });
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expect(
    page.getByRole("menuitem", { name: "ログアウト", exact: true }),
  ).toHaveCount(0);
  const guideLink = documentLink(page);
  await expect(guideLink).toHaveAttribute("href", "/documents/");
  await expect(guideLink.locator("svg")).toBeVisible();
  const guideBounds = requireValue(await guideLink.boundingBox());
  const triggerBounds = requireValue(await trigger.boundingBox());
  expect(guideBounds.x + guideBounds.width).toBeLessThanOrEqual(
    triggerBounds.x,
  );
  expect(
    requireValue(await page.getByRole("banner").boundingBox()).height,
  ).toBeLessThanOrEqual(64);
  expect(triggerBounds.width).toBeLessThanOrEqual(44);
  expect(triggerBounds.height).toBeLessThanOrEqual(44);
  const icon = requireValue(await trigger.locator("svg").boundingBox());
  expect(icon.width).toBeLessThanOrEqual(24);
  const brand = page.getByRole("link", {
    name: "Taskly 企業ガイダンス ホーム",
  });
  const caption = requireValue(
    await brand.getByText("企業ガイダンス", { exact: true }).boundingBox(),
  );
  expect(
    Math.abs(
      caption.y +
        caption.height / 2 -
        triggerBounds.y -
        triggerBounds.height / 2,
    ),
  ).toBeLessThanOrEqual(3);
  const mainNavigation = page.getByRole("navigation", {
    name: "メインナビゲーション",
  });
  const brandBounds = requireValue(await brand.boundingBox());
  const navigationBounds = requireValue(await mainNavigation.boundingBox());
  expect(navigationBounds.x).toBeGreaterThanOrEqual(
    brandBounds.x + brandBounds.width,
  );
  expect(
    navigationBounds.x - brandBounds.x - brandBounds.width,
  ).toBeLessThanOrEqual(40);
  const searchNavigation = mainNavigation.getByRole("link", {
    name: "探す",
    exact: true,
  });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(1430, 890);
    const before = await searchNavigation.evaluate((node) => ({
      color: getComputedStyle(node).color,
      background: getComputedStyle(node).backgroundColor,
    }));
    const beforeBounds = requireValue(await searchNavigation.boundingBox());
    await searchNavigation.hover();
    expect(
      await searchNavigation.evaluate(
        (node) => getComputedStyle(node).backgroundColor,
      ),
    ).toBe("rgba(0, 0, 0, 0)");
    await expect
      .poll(() =>
        searchNavigation.evaluate((node) => getComputedStyle(node).color),
      )
      .not.toBe(before.color);
    expect(await searchNavigation.boundingBox()).toEqual(beforeBounds);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await expect(
    page
      .locator(".view-heading")
      .getByRole("link", { name: "探す", exact: true }),
  ).toHaveCount(0);
  const menu = await openAccount(page);
  await expect(menu).toContainText("検証ユーザー menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(3);
  await expect(
    menu.getByRole("menuitem", { name: "配布資料の案内", exact: true }),
  ).toHaveCount(0);
  const roster = menu.getByRole("menuitem", {
    name: "名簿番号の設定",
    exact: true,
  });
  const about = menu.getByRole("menuitem", {
    name: "このサービスについて",
    exact: true,
  });
  const logout = menu.getByRole("menuitem", {
    name: "ログアウト",
    exact: true,
  });
  await page.keyboard.press("End");
  await expect(logout).toBeFocused();
  await page.keyboard.press("Home");
  await expect(roster).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(logout).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(about).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await openAccount(page);
  await page.getByRole("heading", { name: "探す", exact: true }).click();
  await expect(menu).not.toBeVisible();
  await accountAction(page, "名簿番号の設定");
  const rosterSettings = rosterDialog(page);
  const cancel = rosterSettings.getByRole("button", {
    name: "キャンセル",
    exact: true,
  });
  const modalHeight = requireValue(await rosterSettings.boundingBox()).height;
  await cancel.hover();
  const cancelPadding = await cancel.evaluate((node) => {
    const style = getComputedStyle(node);
    return [
      style.paddingTop,
      style.paddingRight,
      style.paddingBottom,
      style.paddingLeft,
    ].map(parseFloat);
  });
  for (const value of cancelPadding) expect(value).toBeGreaterThan(0);
  expect(requireValue(await rosterSettings.boundingBox()).height).toBe(
    modalHeight,
  );
  await cancel.click();
  await expect(rosterSettings).not.toBeVisible();
  await documentLink(page).click();
  await expect(
    page.getByRole("heading", { name: "配布資料の案内", level: 1 }),
  ).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/documents/");
  await expect(documentLink(page)).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "探す", exact: true }),
  ).toBeVisible();
  await nav(page, "気になる").click();
  await expect(
    page.getByRole("heading", { name: "気になる", level: 1 }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText("見学リスト");
  await expect(page.locator("body")).not.toContainText(
    "保存した企業は、同じTasklyアカウントで確認できます。",
  );
});

test("Brand spacing groups the logo and title before the desktop menu", async ({
  page,
}) => {
  await login(page, "presentation");
  for (const viewport of [
    { width: 320, height: 700 },
    { width: 1024, height: 900 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.getByRole("banner").evaluate((header) => {
      const brand = header.querySelector<HTMLElement>(".brand");
      if (!brand) throw new Error("Expected the Taskly brand in the header");
      const logoElement = brand.querySelector("img");
      const captionElement = brand.querySelector(".brand-caption");
      if (!logoElement || !captionElement)
        throw new Error("Expected both brand logo and service title");
      const logo = logoElement.getBoundingClientRect();
      const caption = captionElement.getBoundingClientRect();
      const brandBounds = brand.getBoundingClientRect();
      const navigation = header.querySelector<HTMLElement>(
        ".desktop-navigation",
      );
      if (!navigation)
        throw new Error("Expected the desktop navigation element");
      const navBounds = navigation.getBoundingClientRect();
      const actionsElement = header.querySelector(".header-right");
      if (!actionsElement)
        throw new Error("Expected the header account actions");
      const actions = actionsElement.getBoundingClientRect();
      const bounds = header.getBoundingClientRect();
      const style = getComputedStyle(header);
      const tokenPixels = (name: string) => {
        const probe = document.createElement("span");
        probe.style.cssText = `position:absolute;visibility:hidden;width:var(${name});height:0;padding:0;border:0`;
        header.append(probe);
        const pixels = probe.getBoundingClientRect().width;
        probe.remove();
        return pixels;
      };
      return {
        logoTitleGap: caption.left - logo.right,
        titleMenuGap: navBounds.left - brandBounds.right,
        smallGap: tokenPixels("--spacing-relative-spacing-lv2"),
        largeGap: tokenPixels("--spacing-relative-spacing-lv7"),
        navigationVisible: getComputedStyle(navigation).display !== "none",
        headerHeight: bounds.height,
        actionsRight: actions.right,
        expectedActionsRight: bounds.right - parseFloat(style.paddingRight),
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    });
    expect(metrics.logoTitleGap).toBeCloseTo(metrics.smallGap, 1);
    expect(metrics.overflow).toBe(false);
    expect(metrics.actionsRight).toBeCloseTo(metrics.expectedActionsRight, 1);
    expect(metrics.headerHeight).toBe(viewport.width < 1024 ? 60 : 64);
    if (viewport.width >= 1024) {
      expect(metrics.navigationVisible).toBe(true);
      expect(metrics.titleMenuGap).toBeCloseTo(metrics.largeGap, 1);
      expect(metrics.titleMenuGap).toBeGreaterThan(metrics.logoTitleGap);
    } else {
      expect(metrics.navigationVisible).toBe(false);
    }
  }
});

test("Long company names align left without underlines and schedule markers align with titles", async ({
  page,
}) => {
  await login(page, "presentation");
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const title = page.getByRole("link", {
      name: "架空よつば研究・環境設備・情報技術・共同研究開発センター株式会社",
      exact: true,
    });
    await title.scrollIntoViewIfNeeded();
    const metrics = await title.evaluate((node) => {
      const style = getComputedStyle(node);
      const range = document.createRange();
      range.selectNodeContents(node);
      return {
        align: style.textAlign,
        lines: range.getClientRects().length,
        decoration: style.textDecorationLine,
      };
    });
    expect(["left", "start"]).toContain(metrics.align);
    expect(metrics.lines).toBeGreaterThan(1);
    expect(metrics.decoration).toBe("none");
    const normalColor = await title.evaluate(
      (node) => getComputedStyle(node).color,
    );
    await title.hover();
    expect(
      await title.evaluate((node) => getComputedStyle(node).textDecorationLine),
    ).toBe("none");
    await expect
      .poll(() => title.evaluate((node) => getComputedStyle(node).color))
      .not.toBe(normalColor);
    const details = title
      .locator("xpath=ancestor::article")
      .getByRole("link", { name: "詳細を見る", exact: true });
    expect(
      await details.evaluate(
        (node) => getComputedStyle(node).textDecorationLine,
      ),
    ).toBe("none");
    const article = title.locator("xpath=ancestor::article");
    const articleHeight = requireValue(await article.boundingBox()).height;
    await details.hover();
    expect(
      await details.evaluate(
        (node) => getComputedStyle(node).textDecorationLine,
      ),
    ).toBe("none");
    const detailPadding = await details.evaluate((node) => {
      const style = getComputedStyle(node);
      return [
        style.paddingTop,
        style.paddingRight,
        style.paddingBottom,
        style.paddingLeft,
      ].map(parseFloat);
    });
    for (const value of detailPadding) expect(value).toBeGreaterThan(0);
    expect(requireValue(await article.boundingBox()).height).toBe(
      articleHeight,
    );
    if (viewport.width === 390) {
      await details.click();
      const companyDialog = page.getByRole("dialog", {
        // Match the text visible to the user, excluding hidden descendants.
        name: await title.innerText(),
        exact: true,
      });
      const close = companyDialog.getByRole("button", {
        name: "閉じる",
        exact: true,
      });
      const actions = requireValue(
        await companyDialog.locator(".company-dialog-actions").boundingBox(),
      );
      expect(requireValue(await close.boundingBox()).width).toBeCloseTo(
        actions.width,
        0,
      );
      await close.click();
      await expect(companyDialog).not.toBeVisible();
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await nav(page, "スケジュール").click();
  const rows = page.locator(".timeline-item");
  for (let index = 0; index < 3; index++) {
    const row = rows.nth(index);
    const dot = requireValue(
      await row.locator(".timeline-track > span").boundingBox(),
    );
    const heading = requireValue(
      await row.getByRole("heading", { level: 2 }).boundingBox(),
    );
    expect(
      Math.abs(dot.y + dot.height / 2 - heading.y - heading.height / 2),
    ).toBeLessThanOrEqual(2);
  }
});

test("A month-long session rotates short-lived access credentials and still revokes on logout", async ({
  page,
  request,
}) => {
  expect(
    (
      await request.post(`${ISSUER}/__test/short-token?subject=refresh`)
    ).status(),
  ).toBe(200);
  await login(page, "refresh");
  const cookie = (await page.context().cookies(API)).find(
    (value) => value.name === "guidance_session",
  );
  expect(cookie).toBeTruthy();
  const remainingDays =
    (requireValue(cookie).expires - Date.now() / 1000) / 86400;
  expect(remainingDays).toBeGreaterThan(29.99);
  expect(remainingDays).toBeLessThanOrEqual(30);
  await expect
    .poll(
      async () =>
        (
          await (
            await request.get(`${ISSUER}/__test/refresh-count?subject=refresh`)
          ).json()
        ).count,
    )
    .toBeGreaterThan(0);
  // The issuer's initial credential expires after two seconds. A refresh must
  // preserve this browser's longer session rather than reusing the old access.
  await expect
    .poll(
      async () => {
        const response = await page.request.get(`${API}/api/me`);
        return response.status() === 200
          ? Date.now() / 1000 - (requireValue(cookie).expires - 30 * 86400)
          : -1;
      },
      { timeout: 7000, intervals: [500] },
    )
    .toBeGreaterThan(2);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "探す", exact: true }),
  ).toBeVisible();
  const loggedOut = page.waitForResponse(
    (response) =>
      response.url() === `${API}/auth/logout` &&
      response.request().method() === "POST",
  );
  await accountAction(page, "ログアウト");
  await expect(
    page.getByRole("button", {
      name: "学校のメールアドレスでログイン",
      exact: true,
    }),
  ).toBeVisible();
  expect((await loggedOut).status()).toBe(204);
  await expectPublicPreview(page);
  expect((await page.request.get(`${API}/api/me`)).status()).toBe(401);
  expect(
    (await page.context().cookies(API)).some(
      (value) => value.name === "guidance_session",
    ),
  ).toBe(false);
  expect(
    (
      await (
        await request.get(`${ISSUER}/__test/active-families?subject=refresh`)
      ).json()
    ).count,
  ).toBe(0);
});

test("A large synthetic catalog renders incrementally on real scrolling without resetting an open detail", async ({
  page,
}) => {
  // This case isolates the rendering cost with synthetic data. All other
  // E2E cases continue through the real Go API and MySQL catalog unchanged.
  const catalog = largeFixture();
  await page.route("**/api/guidance", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(catalog),
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, "presentation");
  await assertCompanyCount(page, 24);
  const first = page.getByRole("link", {
    name: catalog.companies[0].name,
    exact: true,
  });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await assertCompanyCount(page, 48);
  await first.click();
  const dialog = page.getByRole("dialog", {
    name: catalog.companies[0].name,
    exact: true,
  });
  await dialog.getByRole("button", { name: "閉じる", exact: true }).click();
  await assertCompanyCount(page, 48);
  for (const expected of [72, 96, 120, 125]) {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await assertCompanyCount(page, expected);
  }
  await expect(
    page.getByRole("button", { name: "もっと見る", exact: true }),
  ).toHaveCount(0);
  await nav(page, "ホーム").click();
  await nav(page, "探す").click();
  await assertCompanyCount(page, 24);
  const search = page.getByRole("searchbox", {
    name: "企業名・業種・ブース番号で検索",
  });
  await search.fill("検証企業 0001");
  await assertCompanyCount(page, 1);
  await expect(
    page.getByRole("button", { name: "もっと見る", exact: true }),
  ).toHaveCount(0);
  await search.fill("");
  await assertCompanyCount(page, 24);
});

test("Interests appear first and an unsaved card remains undoable until a real reload", async ({
  page,
}) => {
  await login(page, "bob");
  for (const id of ["AM-1", "AM-2", "PM-1", "PM-2"])
    expect(
      (
        await page.request.delete(`${API}/api/bookmarks/${id}`, {
          headers: { Origin: "http://127.0.0.1:3300" },
        })
      ).status(),
    ).toBe(204);
  await page.reload();
  await page
    .getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    })
    .click();
  await nav(page, "気になる").click();
  const kept = page
    .locator(".company-card")
    .filter({ hasText: "架空いろは機械" });
  await expect(kept).toBeVisible();
  const assigned = page.getByRole("heading", {
    name: "指定企業",
    exact: true,
    level: 2,
  });
  const assignedSection = page.getByRole("region", {
    name: "指定企業",
    exact: true,
  });
  const interestHeading = page.getByRole("heading", {
    name: /^気になる \d+$/,
    level: 2,
  });
  expect(
    await interestHeading
      .locator("..")
      .evaluate((node) => !node.closest(".company-card")),
  ).toBe(true);
  expect(
    await assigned.evaluate((node) => !node.closest(".assigned-companies")),
  ).toBe(true);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const frame = await assignedSection.evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          background: style.backgroundColor,
          border: style.borderWidth,
          shadow: style.boxShadow,
        };
      });
      expect(frame).toEqual({
        background: "rgba(0, 0, 0, 0)",
        border: "0px",
        shadow: "none",
      });
      await expect(assignedSection.locator(".assignment-visit")).toHaveCount(4);
      expect(
        requireValue(await assignedSection.boundingBox()).y,
      ).toBeGreaterThan(requireValue(await assigned.boundingBox()).y);
    }
  }
  expect(requireValue(await kept.boundingBox()).y).toBeLessThan(
    requireValue(await assigned.boundingBox()).y,
  );
  await kept
    .getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    })
    .click();
  await expect(kept).toBeVisible();
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "false");
  // The UI is optimistic; persistence assertions wait for the completed write.
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    }),
  ).toBeEnabled();
  expect(
    (await (await page.request.get(`${API}/api/bookmarks`)).json()).company_ids,
  ).not.toContain("AM-2");
  await kept
    .getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    })
    .click();
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    }),
  ).toBeEnabled();
  await page.reload();
  await expect(kept).toBeVisible();
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  await kept
    .getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    })
    .click();
  await nav(page, "ホーム").click();
  await nav(page, "気になる").click();
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "false");
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    }),
  ).toBeEnabled();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "気になる", exact: true }),
  ).toBeVisible();
  await expect(kept).toHaveCount(0);
});

test("Logout and another account do not inherit retained interest cards", async ({
  page,
}) => {
  await login(page, "bob");
  const add = page.getByRole("button", {
    name: "架空いろは機械を気になるに追加",
    exact: true,
  });
  if (!(await add.count()))
    await page
      .getByRole("button", {
        name: "架空いろは機械を気になるから解除",
        exact: true,
      })
      .click();
  await add.click();
  await nav(page, "気になる").click();
  const kept = page
    .locator(".company-card")
    .filter({ hasText: "架空いろは機械" });
  await kept
    .getByRole("button", {
      name: "架空いろは機械を気になるから解除",
      exact: true,
    })
    .click();
  await expect(kept).toBeVisible();
  await accountAction(page, "ログアウト");
  await expect(
    page.getByRole("button", {
      name: "学校のメールアドレスでログイン",
      exact: true,
    }),
  ).toBeVisible();
  await expectPublicPreview(page);
  await expect(kept).toBeVisible();
  await expect(
    kept.getByRole("button", {
      name: "架空いろは機械を気になるに追加",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "false");
  await login(page, "alice", "/favorites/");
  expect(
    (await (await page.request.get(`${API}/api/bookmarks`)).json()).company_ids,
  ).not.toContain("AM-2");
  await expect(kept).toHaveCount(0);
});

test("Interest changes appear before a delayed API response and roll back a failed write", async ({
  page,
}) => {
  await login(page, "bob");
  for (const id of ["AM-1", "AM-2", "PM-1", "PM-2"])
    expect(
      (
        await page.request.delete(`${API}/api/bookmarks/${id}`, {
          headers: { Origin: "http://127.0.0.1:3300" },
        })
      ).status(),
    ).toBe(204);
  await page.reload();
  const company = page
    .locator(".company-card")
    .filter({ hasText: "架空いろは機械" });
  const favorite = company.getByRole("button", {
    name: /架空いろは機械を気になる/,
  });
  let releaseSuccess!: () => void;
  let successReceived!: () => void;
  const successGate = new Promise<void>((resolve) => {
    releaseSuccess = resolve;
  });
  const successReady = new Promise<void>((resolve) => {
    successReceived = resolve;
  });
  const bookmarkURL = `${API}/api/bookmarks/AM-2`;
  // The write and persistence use the real Go service and MySQL. Only delivery
  // of its response is delayed, so the optimistic state cannot await success.
  await page.route(bookmarkURL, async (route) => {
    const response = await route.fetch();
    successReceived();
    await successGate;
    await route.fulfill({ response });
  });
  await favorite.click();
  await successReady;
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(favorite).toHaveAttribute("aria-busy", "true");
  await expect(favorite).toBeDisabled();
  await expect(nav(page, "気になる")).toContainText("1");
  releaseSuccess();
  await expect(favorite).toBeEnabled();
  expect(
    (await (await page.request.get(`${API}/api/bookmarks`)).json()).company_ids,
  ).toContain("AM-2");
  await page.unroute(bookmarkURL);
  await nav(page, "気になる").click();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");

  let releaseFailure!: () => void;
  let failureReceived!: () => void;
  const failureGate = new Promise<void>((resolve) => {
    releaseFailure = resolve;
  });
  const failureReady = new Promise<void>((resolve) => {
    failureReceived = resolve;
  });
  // This case substitutes an unavailable bookmark response only; the real
  // persisted record must stay intact and the optimistic removal must reverse.
  await page.route(bookmarkURL, async (route) => {
    failureReceived();
    await failureGate;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "synthetic_unavailable" }),
    });
  });
  await favorite.click();
  await failureReady;
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await expect(favorite).toHaveAttribute("aria-busy", "true");
  await expect(company).toBeVisible();
  await expect(nav(page, "気になる").locator(".saved-count")).toHaveCount(0);
  releaseFailure();
  await expect(favorite).toBeEnabled();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await expect(nav(page, "気になる")).toContainText("1");
  const errorAlert = page.getByRole("alert").filter({
    hasText:
      "情報を取得できませんでした。時間をおいて、もう一度お試しください。",
  });
  await expect(errorAlert).toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    expect(
      await renderedForegroundContrast(
        errorAlert.locator(".spui-InlineNotification-text"),
      ),
    ).toBeGreaterThanOrEqual(4.5);
  }
  await page.emulateMedia({ colorScheme: "light" });
  expect(
    (await (await page.request.get(`${API}/api/bookmarks`)).json()).company_ids,
  ).toContain("AM-2");
  await page.unroute(bookmarkURL);
  await page.reload();
  await expect(favorite).toHaveAttribute("aria-pressed", "true");
  await favorite.click();
  await expect(favorite).toHaveAttribute("aria-pressed", "false");
  await expect(favorite).toBeEnabled();
  await expect(company).toBeVisible();
  await page.reload();
  await expect(company).toHaveCount(0);
});

test("Event-day defaults follow JST noon across real search and map pages", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2030-05-13T09:01:00+09:00"));
  await login(page, "presentation", "/search/");
  await expect(
    page.getByRole("radio", { name: "すべて", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 4);
  await page.clock.setFixedTime(new Date("2030-05-14T09:01:00+09:00"));
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 2);
  expect(new URL(page.url()).searchParams.has("session")).toBe(false);
  await nav(page, "マップ").click();
  await expect(
    page.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    }),
  ).toBeVisible();
  await page.clock.setFixedTime(new Date("2030-05-14T12:00:00+09:00"));
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "午後の部", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("button", {
      name: "午後 ブース 1 架空みらい建設",
      exact: true,
    }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.has("session")).toBe(false);
  await nav(page, "探す").click();
  await expect(
    page.getByRole("radio", { name: "午後の部", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 2);
  await page.clock.setFixedTime(new Date("2030-05-15T09:01:00+09:00"));
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "すべて", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 4);
  await nav(page, "マップ").click();
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    }),
  ).toBeVisible();
});

test("Manual AM and all choices survive the live clock, reload and browser history", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date("2030-05-14T13:01:00+09:00"));
  await login(page, "routing", "/search/?session=AM");
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 2);
  await nav(page, "マップ").click();
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  await nav(page, "探す").click();
  await page.getByRole("radio", { name: "すべて", exact: true }).click();
  await assertCompanyCount(page, 4);
  expect(new URL(page.url()).searchParams.get("session")).toBe("all");
  await page.clock.setFixedTime(new Date("2030-05-14T14:01:00+09:00"));
  await page.reload();
  await expect(
    page.getByRole("radio", { name: "すべて", exact: true }),
  ).toBeChecked();
  await assertCompanyCount(page, 4);
  await page.goBack();
  await expect(
    page.getByRole("radio", { name: "午前の部", exact: true }),
  ).toBeChecked();
  expect(new URL(page.url()).searchParams.get("session")).toBe("AM");
  await page.goForward();
  await expect(
    page.getByRole("radio", { name: "すべて", exact: true }),
  ).toBeChecked();
  expect(new URL(page.url()).searchParams.get("session")).toBe("all");
});

test("The schedule's current row and next term advance through a real browser clock", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2030-05-14T09:00:00+09:00") });
  await login(page, "presentation", "/schedule/");
  await page.clock.pauseAt(new Date("2030-05-14T09:04:59+09:00"));
  const status = page.getByRole("status", {
    name: "現在のスケジュール",
    exact: true,
  });
  await expect(status).toContainText("現在時刻 09:04");
  const current = page.locator('.timeline-item[aria-current="time"]');
  await expect(current).toContainText("検証ターム1");
  await expect(current.getByText("現在", { exact: true })).toBeVisible();
  await page.clock.runFor(1000);
  await expect(current).toHaveCount(0);
  await expect(status).toContainText("次は 09:10");
  await expect(page.locator('.timeline-item[data-state="next"]')).toContainText(
    "検証ターム2",
  );
  await expect(status).toContainText("現在時刻 09:05");
  await page.getByRole("button", { name: "現在時刻を隠す" }).click();
  await expect(status.locator("time")).toHaveCount(0);
  await page.clock.runFor(5 * 60_000);
  await expect(current).toContainText("検証ターム2");
  await expect(status.locator("time")).toHaveCount(0);
  await page.getByRole("button", { name: "現在時刻を表示" }).click();
  await expect(status).toContainText("現在時刻 09:10");
  await page.clock.fastForward(4 * 60 * 60_000 + 25 * 60_000);
  await expect(current).toHaveCount(0);
  await expect(status).toContainText("終了");
  await page.clock.setSystemTime(new Date("2030-05-15T00:00:00+09:00"));
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await expect(status).toHaveCount(0);
});

for (const width of [320, 390, 1024, 1440]) {
  test(`Map controls retain their right-hand position around the company panel at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await login(page, "map", "/map/?session=AM&focus=AM-1");
    const full = page.locator('.venue-map[data-mode="fullscreen"]');
    const first = full.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    });
    const controls = [
      full.getByRole("button", { name: "マップを拡大", exact: true }),
      full.getByRole("button", { name: "マップの表示をリセット", exact: true }),
      full.getByRole("button", { name: "マップを縮小", exact: true }),
      full.getByRole("button", { name: "検証1階マップ", exact: true }),
      full.getByRole("button", { name: "検証2階マップ", exact: true }),
    ];
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await expect(full.locator(".venue-map-search-panel")).toHaveCSS(
        "translate",
        "none",
      );
      const input = full.getByRole("searchbox", {
        name: "名前・ブース番号",
        exact: true,
      });
      expect(
        await renderedForegroundContrast(input, "placeholder"),
      ).toBeGreaterThanOrEqual(4.5);
      await expectCenteredIcon(
        full.locator(".venue-map-search-icon svg"),
        input,
      );
      const filter = full.getByRole("button", {
        name: "絞り込み",
        exact: true,
      });
      await expect(filter).toHaveText("");
      await expect(filter.locator("svg")).toBeVisible();
      await expect(filter).toHaveAttribute("aria-expanded", "false");
      await expect(filter).toHaveAttribute("aria-pressed", "false");
      await expect(filter).toHaveAccessibleDescription("指定条件0件");
      const inputBounds = requireValue(await input.boundingBox());
      const filterBounds = requireValue(await filter.boundingBox());
      expect(
        Math.abs(
          filterBounds.y +
            filterBounds.height / 2 -
            inputBounds.y -
            inputBounds.height / 2,
        ),
      ).toBeLessThanOrEqual(1);
      expect(filterBounds.x).toBeGreaterThanOrEqual(
        inputBounds.x + inputBounds.width,
      );
      await filter.click();
      await expect(filter).toHaveAttribute("aria-expanded", "true");
      const filters = full.getByRole("region", {
        name: "マップの絞り込み",
        exact: true,
      });
      const savedOnly = filters.getByRole("checkbox", {
        name: "気になるのみ",
        exact: true,
      });
      for (const icon of await filters.locator(".spui-Checkbox-icon").all()) {
        expect(
          await renderedForegroundContrast(icon, "border"),
        ).toBeGreaterThanOrEqual(3);
      }
      // Spindle's native input is visually hidden beneath its visible outline.
      // Click the associated label, as a pointer user does, without forcing a hidden-input click.
      const savedOnlyLabel = savedOnly.locator("xpath=ancestor::label");
      await savedOnlyLabel.click();
      await expect(savedOnly).toBeChecked();
      await expect(filter).toHaveAttribute("aria-pressed", "true");
      await expect(filter).toHaveAccessibleDescription("指定条件1件");
      await savedOnlyLabel.click();
      await expect(savedOnly).not.toBeChecked();
      await filters
        .getByRole("button", { name: "閉じる", exact: true })
        .click();
      const legendToggle = full.getByRole("button", {
        name: "凡例",
        exact: true,
      });
      await legendToggle.click();
      const legend = full.getByRole("list", {
        name: "マップの凡例",
        exact: true,
      });
      await expect(legend).toBeVisible();
      await expect(legend.getByRole("listitem")).toHaveText([
        "選択中",
        "指定企業",
        "気になる",
      ]);
      for (const [key, border, light, dark] of [
        [
          "selected",
          "rgb(0, 145, 255)",
          "rgb(214, 235, 255)",
          "rgb(36, 71, 96)",
        ],
        [
          "assigned",
          "rgb(35, 123, 49)",
          "rgb(201, 234, 203)",
          "rgb(50, 99, 65)",
        ],
        [
          "saved",
          colorScheme === "dark" ? "rgb(225, 154, 97)" : "rgb(178, 89, 37)",
          "rgb(255, 209, 173)",
          "rgb(121, 70, 40)",
        ],
      ]) {
        const swatch = legend.locator(`[data-key="${key}"]`);
        await expect(swatch).toHaveCSS("border-color", border);
        await expect(swatch).toHaveCSS(
          "background-color",
          colorScheme === "dark" ? dark : light,
        );
      }
      for (const control of controls) await expectUnobstructed(control);
      await legendToggle.click();
      const before = await Promise.all(
        controls.map((control) => control.boundingBox()),
      );
      for (const control of controls) await expectUnobstructed(control);
      const floorsBefore = requireValue(
        await full.locator(".venue-map-floors").boundingBox(),
      );
      expect(floorsBefore.x + floorsBefore.width).toBeGreaterThan(width - 40);
      // Keyboard selection opens the same panel without depending on an overlaid drawing hit target.
      await first.focus();
      await page.keyboard.press("Enter");
      const panel = page.getByRole("region", {
        name: "架空あおばソフト",
        exact: true,
      });
      await expect(panel).toBeVisible();
      const identity = panel.getByRole("group", {
        name: "架空あおばソフト",
        exact: true,
      });
      await expect(
        identity.getByRole("button", { name: /^架空あおばソフトを気になる/ }),
      ).toBeVisible();
      await expect(
        panel.locator(".booth-detail").getByRole("button"),
      ).toHaveCount(0);
      const panelBounds = requireValue(await panel.boundingBox());
      for (let index = 0; index < controls.length; index++) {
        const bounds = requireValue(await controls[index].boundingBox());
        expect(bounds.x).toBeCloseTo(requireValue(before[index]).x, 0);
        if (width >= 1024)
          expect(bounds.y).toBeCloseTo(requireValue(before[index]).y, 0);
        await expectUnobstructed(controls[index]);
        const overlaps =
          bounds.x < panelBounds.x + panelBounds.width &&
          bounds.x + bounds.width > panelBounds.x &&
          bounds.y < panelBounds.y + panelBounds.height &&
          bounds.y + bounds.height > panelBounds.y;
        expect(overlaps).toBe(false);
      }
      await controls[4].click();
      await expect(
        full.getByRole("img", { name: "検証2階マップ", exact: true }),
      ).toBeVisible();
      await expect(panel).toBeVisible();
      await controls[3].click();
      await expect(
        full.getByRole("img", { name: "検証1階マップ", exact: true }),
      ).toBeVisible();
      await controls[0].click();
      await expect(controls[1]).toHaveAccessibleDescription(
        "現在の倍率 125パーセント",
      );
      await controls[1].click();
      await expect(controls[1]).toHaveAccessibleDescription(
        "現在の倍率 100パーセント",
      );
      await panel
        .getByRole("button", { name: "企業情報を閉じる", exact: true })
        .click();
      await expect(panel).not.toBeVisible();
    }
  });
}

test("Search controls stay balanced and company links change only text across system themes", async ({
  page,
}) => {
  await login(page, "presentation", "/search/");
  for (const width of [320, 390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      const searchFrame = await page
        .locator(".company-search")
        .evaluate((node) => {
          const style = getComputedStyle(node);
          return {
            background: style.backgroundColor,
            border: style.borderWidth,
            shadow: style.boxShadow,
            padding: style.padding,
          };
        });
      expect(searchFrame).toEqual({
        background: "rgba(0, 0, 0, 0)",
        border: "0px",
        shadow: "none",
        padding: "0px",
      });
      const inputBorder = await page
        .getByRole("searchbox")
        .evaluate((node) => parseFloat(getComputedStyle(node).borderTopWidth));
      expect(inputBorder).toBeGreaterThan(0);
      expect(
        await renderedForegroundContrast(
          page.getByRole("searchbox"),
          "placeholder",
        ),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await renderedForegroundContrast(
          page.locator(".saved-filter .spui-Checkbox-icon"),
          "border",
        ),
      ).toBeGreaterThanOrEqual(3);
      await expectCenteredIcon(
        page.locator(".company-search-icon svg"),
        page.getByRole("searchbox", {
          name: "企業名・業種・ブース番号で検索",
          exact: true,
        }),
      );
      const options = page
        .getByRole("group", { name: "参加時間帯", exact: true })
        .getByRole("radio");
      await expect(options).toHaveCount(3);
      const boxes = await options.evaluateAll((nodes) =>
        nodes.map((node) => {
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return {
            width: rect.width,
            height: rect.height,
            paddingLeft: parseFloat(style.paddingLeft),
            paddingRight: parseFloat(style.paddingRight),
          };
        }),
      );
      for (const box of boxes) {
        expect(box.width).toBeCloseTo(boxes[0].width, 0);
        expect(box.height).toBeGreaterThanOrEqual(30);
        expect(box.paddingLeft).toBeGreaterThanOrEqual(12);
        expect(box.paddingRight).toBeGreaterThanOrEqual(12);
      }
      expect(
        await page.locator("body").evaluate((node) => node.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 1440, height: 844 });
  await page.goto("/search/");
  const firstCard = page.locator(".company-card").filter({
    has: page.getByRole("link", { name: "架空あおばソフト", exact: true }),
  });
  const save = firstCard.getByRole("button", {
    name: /^架空あおばソフトを気になる/,
  });
  if ((await save.getAttribute("aria-pressed")) !== "true") await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectTextOnlyHover(
      page,
      firstCard.getByRole("link", { name: "架空あおばソフト", exact: true }),
    );
  }
  await page.goto("/favorites/");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await expectTextOnlyHover(
      page,
      page.locator(".favorites-panel .company-name-link > a").first(),
    );
    await expectTextOnlyHover(
      page,
      page.locator(".assigned-companies .company-name-link > a").first(),
    );
  }
});

for (const width of [320, 390, 1440]) {
  test(`The map card close action floats independently of one-line and wrapped company headings at ${width}px`, async ({
    page,
  }) => {
    const shortName = "検証企業";
    const longName = "検証用の長い企業名 & 研究開発部門を含む株式会社";
    await page.route("**/api/guidance", async (route) => {
      const response = await route.fetch();
      const catalog = await response.json();
      catalog.companies.find(
        (company: { id: string }) => company.id === "AM-1",
      ).name = shortName;
      catalog.companies.find(
        (company: { id: string }) => company.id === "AM-2",
      ).name = longName;
      await route.fulfill({ response, json: catalog });
    });
    await page.setViewportSize({ width, height: 900 });
    await login(page, "map", "/map/?session=AM");
    const full = page.locator('.venue-map[data-mode="fullscreen"]');
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      for (const [index, name] of [shortName, longName].entries()) {
        const booth = full.getByRole("button", {
          name: `午前 ブース ${index + 1} ${name}`,
          exact: true,
        });
        await booth.focus();
        await page.keyboard.press("Enter");
        const panel = page.getByRole("region", { name, exact: true });
        const heading = panel.getByRole("heading", { name, exact: true });
        const close = panel.getByRole("button", {
          name: "企業情報を閉じる",
          exact: true,
        });
        await expect(panel).toBeVisible();
        await expect(panel.locator(".map-company-panel-surface")).toHaveCSS(
          "translate",
          "none",
        );
        const google = panel.getByRole("link", {
          name: "Googleで調べる",
          exact: true,
        });
        const favorite = panel.getByRole("button", {
          name: new RegExp(
            `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}を気になる`,
          ),
        });
        const searchURL = new URL(
          requireValue(await google.getAttribute("href")),
        );
        expect(searchURL.origin).toBe("https://google.com");
        expect(searchURL.pathname).toBe("/search");
        expect([...searchURL.searchParams.keys()]).toEqual(["q"]);
        expect(searchURL.searchParams.get("q")).toBe(name);
        await expect(google).toHaveAttribute("target", "_blank");
        await expect(google).toHaveAttribute("rel", "noopener noreferrer");
        await expectUnobstructed(google);
        const actionsBox = requireValue(
          await panel.locator(".company-detail-actions").boundingBox(),
        );
        const googleBox = requireValue(await google.boundingBox());
        const favoriteBox = requireValue(await favorite.boundingBox());
        expect(googleBox.x).toBeGreaterThanOrEqual(actionsBox.x);
        expect(googleBox.x + googleBox.width).toBeLessThanOrEqual(
          actionsBox.x + actionsBox.width + 1,
        );
        expect(googleBox.height).toBeGreaterThanOrEqual(32);
        const overlap =
          googleBox.x < favoriteBox.x + favoriteBox.width &&
          googleBox.x + googleBox.width > favoriteBox.x &&
          googleBox.y < favoriteBox.y + favoriteBox.height &&
          googleBox.y + googleBox.height > favoriteBox.y;
        expect(overlap).toBe(false);
        await expectCompanyActionSizing(page, google, favorite);
        if (colorScheme === "light" && index === 1) {
          await page.context().route("https://google.com/**", (route) =>
            route.fulfill({
              contentType: "text/html",
              body: "<html lang='ja'><title>検証用検索結果</title><p>検証用</p></html>",
            }),
          );
          const originalURL = page.url();
          const opened = page.context().waitForEvent("page");
          await google.click();
          const searchPage = await opened;
          await searchPage.waitForLoadState();
          expect(new URL(searchPage.url()).searchParams.get("q")).toBe(name);
          expect(await searchPage.evaluate(() => window.opener === null)).toBe(
            true,
          );
          await searchPage.close();
          expect(page.url()).toBe(originalURL);
          await expect(panel).toBeVisible();
        }
        const geometry = await panel.evaluate((node) => {
          const title = node.querySelector("h2");
          const row = node.querySelector(".company-detail-heading");
          const button = node.querySelector(".map-company-close > button");
          const industry = node.querySelector(".industry-tags");
          if (!title || !row || !button || !industry)
            throw new Error(
              "Expected the complete company panel before measuring its layout",
            );
          const frame = node.getBoundingClientRect(),
            titleBox = title.getBoundingClientRect(),
            rowBox = row.getBoundingClientRect(),
            buttonBox = button.getBoundingClientRect(),
            industryBox = industry.getBoundingClientRect();
          return {
            titleHeight: titleBox.height,
            lineHeight: parseFloat(getComputedStyle(title).lineHeight),
            rowHeight: rowBox.height,
            buttonHeight: buttonBox.height,
            rightInset: frame.right - buttonBox.right,
            topInset: buttonBox.top - frame.top,
            titleRight: titleBox.right,
            buttonLeft: buttonBox.left,
            industryGap: industryBox.top - titleBox.bottom,
          };
        });
        // The company heading follows its own typography rather than the 44px action.
        expect(geometry.rowHeight).toBeCloseTo(geometry.titleHeight, 1);
        if (index === 0) {
          expect(geometry.titleHeight).toBeCloseTo(geometry.lineHeight, 1);
          expect(geometry.titleHeight).toBeLessThan(geometry.buttonHeight);
        } else {
          expect(geometry.titleHeight).toBeGreaterThan(geometry.lineHeight);
        }
        expect(geometry.industryGap).toBeCloseTo(12, 1);
        expect(geometry.rightInset).toBeCloseTo(17, 1);
        expect(geometry.topInset).toBeCloseTo(17, 1);
        expect(geometry.titleRight).toBeLessThan(geometry.buttonLeft);
        await expectUnobstructed(close);
        // The floating action remains usable on a touch-sized viewport and returns focus to the booth.
        await close.click();
        await expect(panel).not.toBeVisible();
        await expect(booth).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(heading).toBeFocused();
        await close.focus();
        await page.keyboard.press("Enter");
        await expect(panel).not.toBeVisible();
        await expect(booth).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(heading).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(panel).not.toBeVisible();
        await expect(booth).toBeFocused();
      }
    }
    await page
      .getByRole("navigation", {
        name: width < 1024 ? "モバイルナビゲーション" : "メインナビゲーション",
        exact: true,
      })
      .getByRole("link", { name: "探す", exact: true })
      .click();
    await page.getByRole("link", { name: shortName, exact: true }).click();
    const directoryDialog = page.getByRole("dialog", {
      name: shortName,
      exact: true,
    });
    await expect(directoryDialog).toBeVisible();
    const directoryGoogle = directoryDialog.getByRole("link", {
      name: "Googleで調べる",
      exact: true,
    });
    expect(
      new URL(
        requireValue(await directoryGoogle.getAttribute("href")),
      ).searchParams.get("q"),
    ).toBe(shortName);
    expect(
      new URL(requireValue(await directoryGoogle.getAttribute("href")))
        .pathname,
    ).toBe("/search");
    await expectUnobstructed(directoryGoogle);
    await expectCompanyActionSizing(
      page,
      directoryGoogle,
      directoryDialog.getByRole("button", {
        name: new RegExp(`^${shortName}を気になる`),
      }),
    );
    await directoryGoogle.focus();
    await expect(directoryGoogle).toBeFocused();

    await expect(
      directoryDialog.getByRole("button", {
        name: "企業情報を閉じる",
        exact: true,
      }),
    ).toHaveCount(0);
    await directoryDialog
      .getByRole("button", { name: "閉じる", exact: true })
      .click();
    await expect(directoryDialog).not.toBeVisible();
  });
}

test.describe("Mobile navigation pointer feedback", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("Footer links stay unpainted during hover, mouse press and touch while retaining selection and keyboard focus", async ({
    page,
  }) => {
    await login(page, "mobile", "/");
    const footer = page.getByRole("navigation", {
      name: "モバイルナビゲーション",
    });
    const list = footer.getByRole("link", { name: "ホーム", exact: true });
    const search = footer.getByRole("link", { name: "探す", exact: true });
    const client = await page.context().newCDPSession(page);
    async function expectUnpainted(link: Locator) {
      const frames = await link.evaluate(async (node) => {
        const samples = [];
        for (let frame = 0; frame < 8; frame++) {
          const style = getComputedStyle(node);
          samples.push({
            background: style.backgroundColor,
            tapHighlight: style.getPropertyValue("-webkit-tap-highlight-color"),
            transition: style.transitionDuration,
          });
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
          );
        }
        return samples;
      });
      for (const sample of frames) {
        expect(sample.background).toBe("rgba(0, 0, 0, 0)");
        expect(sample.tapHighlight).toBe("rgba(0, 0, 0, 0)");
        expect(sample.transition).toBe("0s");
      }
    }
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await list.click();
      await expect(list).toHaveAttribute("aria-current", "page");
      await expect(list.locator("svg")).toHaveAttribute("data-filled", "true");
      await page.mouse.move(0, 0);
      const beforeHover = await search.evaluate(
        (node) => getComputedStyle(node).color,
      );
      await search.hover();
      expect(
        await search.evaluate((node) => getComputedStyle(node).color),
      ).not.toBe(beforeHover);
      await expectUnpainted(search);
      await page.mouse.down();
      expect(await search.evaluate((node) => node.matches(":active"))).toBe(
        true,
      );
      await expectUnpainted(search);
      await page.mouse.up();
      await list.click();
      const bounds = requireValue(await search.boundingBox());
      await client.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [
          { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 },
        ],
      });
      await expectUnpainted(search);
      await client.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      await expect(search).toHaveAttribute("aria-current", "page");
      await expect(search.locator("svg")).toHaveAttribute(
        "data-filled",
        "true",
      );
      await expectUnpainted(search);
      await search.focus();
      await page.keyboard.press("Tab");
      const next = footer.getByRole("link", { name: "予定", exact: true });
      await expect(next).toBeFocused();
      expect(
        await next.evaluate((node) => node.matches(":focus-visible")),
      ).toBe(true);
      expect(
        await next.evaluate((node) => getComputedStyle(node).outlineStyle),
      ).toBe("solid");
      expect(
        await next.evaluate((node) => getComputedStyle(node).outlineWidth),
      ).toBe("2px");
    }
    await client.detach();
  });
});

async function expectServiceInformation(page: Page, width: number) {
  const trigger = page.getByRole("button", {
    name: "ユーザーメニュー",
    exact: true,
  });
  const menu = await openAccount(page);
  const names = (await menu.getByRole("menuitem").allTextContents()).map(
    (value) => value.trim(),
  );
  expect(names.slice(-2)).toEqual(["このサービスについて", "ログアウト"]);
  const about = menu.getByRole("menuitem", {
    name: "このサービスについて",
    exact: true,
  });
  await expect(about.locator("svg")).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(about).toBeFocused();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "このサービスについて",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(menu).not.toBeVisible();
  expect(await dialog.evaluate((node) => node.matches(":modal"))).toBe(true);
  await expect(
    dialog.getByRole("heading", { name: "Taskly 企業ガイダンス", exact: true }),
  ).toBeVisible();
  await expect(dialog).toContainText("© 2026 asari");
  const policies = dialog.getByRole("link", {
    name: "規約とポリシー",
    exact: true,
  });
  const author = dialog.getByRole("link", { name: "asari", exact: true });
  await expect(policies).toHaveAttribute(
    "href",
    "https://policies.taskly.iy0306.com/",
  );
  await expect(author).toHaveAttribute("href", "https://x.com/asari194617");
  for (const link of [policies, author]) {
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(
      await link.evaluate((node) => getComputedStyle(node).textDecorationLine),
    ).toBe("none");
  }
  const close = dialog.getByRole("button", { name: "閉じる", exact: true });
  await expect(dialog.getByRole("button")).toHaveCount(1);
  await expect(close).toBeFocused();
  for (const control of [policies, author, close]) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
  }
  for (const control of [author, policies, close]) {
    await page.keyboard.press("Shift+Tab");
    await expect(control).toBeFocused();
  }
  const bounds = requireValue(await dialog.boundingBox());
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  expect(
    await page.locator("body").evaluate((node) => node.scrollWidth),
  ).toBeLessThanOrEqual(width);
  const contentWidth = await dialog
    .locator(".dialog-inner")
    .evaluate((node) => {
      const style = getComputedStyle(node);
      return (
        node.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      );
    });
  expect(requireValue(await close.boundingBox()).width).toBeCloseTo(
    contentWidth,
    0,
  );
  await close.click();
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await accountAction(page, "このサービスについて");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await page.context().setOffline(true);
  try {
    const offlineMenu = await openAccount(page);
    await expect(
      offlineMenu.getByRole("menuitem", {
        name: "名簿番号の設定",
        exact: true,
      }),
    ).toBeDisabled();
    await offlineMenu
      .getByRole("menuitem", { name: "このサービスについて", exact: true })
      .click();
    await expect(dialog).toBeVisible();
    await expect(policies).toHaveAttribute(
      "href",
      "https://policies.taskly.iy0306.com/",
    );
    await close.click();
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
  } finally {
    await page.context().setOffline(false);
  }
}

for (const width of [320, 1440]) {
  for (const colorScheme of ["light", "dark"] as const) {
    test(`Service information is accessible at ${width}px in ${colorScheme}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ colorScheme });
      await login(page, "menu");
      const mutations: string[] = [];
      page.on("request", (request) => {
        if (
          new URL(request.url()).origin === API &&
          !["GET", "HEAD", "OPTIONS"].includes(request.method())
        ) {
          mutations.push(
            `${request.method()} ${new URL(request.url()).pathname}`,
          );
        }
      });
      await expectServiceInformation(page, width);
      expect(mutations).toEqual([]);
    });
  }
}
