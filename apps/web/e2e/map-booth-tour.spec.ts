import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { fixture } from "../tests/fixtures";
import { requireValue } from "../tests/required";

const tourKey = "guidance-map-booth-tour-v1";
const guide = (page: Page) =>
  page.getByRole("region", { name: "会場マップのガイド", exact: true });
const map = (page: Page) => page.locator('.venue-map[data-mode="fullscreen"]');
const booth = (page: Page) =>
  map(page).locator(
    '.venue-map-booth[aria-describedby*="map-booth-tour-description"]',
  );

// Only synthetic GET responses: no login, bookmark or preference writes.
async function syntheticMap(
  page: Page,
  options: {
    empty?: boolean;
    noBooths?: boolean;
    noCompanies?: boolean;
    smallBooths?: boolean;
    brokenImage?: boolean;
    roster?: number | null;
    waitForImage?: Promise<void>;
  } = {},
) {
  const data = fixture();
  for (const document of data.documents) {
    document.image_width = 100;
    document.image_height = 100;
    if (options.noBooths) document.booths = [];
    if (options.smallBooths && document.booths)
      document.booths = document.booths.map((booth) => ({
        ...booth,
        y: 0.4,
        width: 0.02,
        height: 0.02,
      }));
  }
  if (options.empty) data.documents = [];
  if (options.noCompanies) data.companies = [];
  await page.route(
    /\/api\/|\/synthetic-guidance-documents\/map-tour.svg/,
    async (route) => {
      const request = route.request();
      expect(request.method()).toBe("GET");
      const path = new URL(request.url()).pathname;
      const headers = {
        "Access-Control-Allow-Origin": "http://127.0.0.1:3300",
        "Access-Control-Allow-Credentials": "true",
      };
      if (path === "/synthetic-guidance-documents/map-tour.svg") {
        await options.waitForImage;
        return route.fulfill({
          headers,
          contentType: "image/svg+xml",
          body: options.brokenImage
            ? "invalid image"
            : '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="white"/><rect x="10" y="10" width="20" height="20" fill="#ddd"/><text x="18" y="24" font-size="12">1</text><rect x="55" y="10" width="20" height="20" fill="#ddd"/><text x="63" y="24" font-size="12">2</text></svg>',
        });
      }
      const responses: Record<string, unknown> = {
        "/api/me": {
          user: {
            sub: "synthetic-map-tour",
            name: "合成テスト",
            email: "map-tour@example.invalid",
          },
        },
        "/api/guidance": data,
        "/api/bookmarks": { company_ids: [] },
        "/api/preferences": {
          department: "電子制御工学科",
          grade: 4,
          roster_number: options.roster === undefined ? 7 : options.roster,
        },
      };
      if (/^\/api\/documents\/[^/]+\/url$/.test(path)) {
        return route.fulfill({
          headers,
          json: {
            url: "http://127.0.0.1:3373/synthetic-guidance-documents/map-tour.svg",
            expires_at: "2030-01-01T00:00:00Z",
          },
        });
      }
      return route.fulfill({
        headers,
        status: path in responses ? 200 : 404,
        json: responses[path] ?? {},
      });
    },
  );
}

async function camera(page: Page) {
  return map(page)
    .locator(".venue-map-viewport")
    .evaluate((element) => ({
      left: element.scrollLeft,
      top: element.scrollTop,
      transform:
        element.querySelector<HTMLElement>(".venue-map-canvas")?.style
          .transform,
    }));
}

async function withinScreen(locator: Locator, page: Page) {
  const bounds = requireValue(await locator.boundingBox());
  expect(bounds).not.toBeNull();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(
    requireValue(page.viewportSize()).width,
  );
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(
    requireValue(page.viewportSize()).height,
  );
}

async function expectExposed(control: Locator) {
  await expect(control).toBeFocused();
  await expect
    .poll(() =>
      control.evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return node.contains(
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ),
        );
      }),
    )
    .toBe(true);
}

test.describe("Compact map and search controls", () => {
  test.use({ serviceWorkers: "block", viewport: { width: 320, height: 440 } });

  test("keyboard focus clears map overlays without selecting a booth", async ({
    page,
  }) => {
    await syntheticMap(page);
    await page.goto("/map/?session=AM");
    const first = map(page).locator('[data-booth="1"]');
    const second = map(page).locator('[data-booth="2"]');
    await expect(first).toBeEnabled();
    await map(page).locator(".venue-map-viewport").focus();
    await page.keyboard.press("Tab");
    await expectExposed(first);
    await page.keyboard.press("ArrowRight");
    await expectExposed(second);
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await expect(page).toHaveURL("/map/?session=AM");
    await expect(
      map(page).getByRole("button", { name: "マップの表示をリセット" }),
    ).toHaveAccessibleDescription("現在の倍率 100パーセント");
  });

  test("search card controls clear the bottom navigation when tabbing", async ({
    page,
  }) => {
    await syntheticMap(page);
    await page.goto("/search/");
    await expect(page.locator(".company-card").first()).toBeVisible();
    for (const height of [440, 568]) {
      await page.setViewportSize({ width: 320, height });
      await page.getByRole("searchbox").focus();
      let reached = 0;
      for (let i = 0; i < 24; i++) {
        await page.keyboard.press("Tab");
        if (await page.locator(".mobile-navigation :focus").count()) break;
        const control = page.locator(".company-card :focus");
        if (await control.count()) {
          await expectExposed(control);
          reached++;
        }
      }
      expect(reached).toBeGreaterThan(1);
    }
  });

  test("the pan controls move the map by tapping without changing zoom", async ({
    page,
  }) => {
    await syntheticMap(page);
    await page.goto("/map/?session=AM");
    await expect(map(page).getByRole("img")).toBeVisible();
    const button = (name: string) =>
      map(page).getByRole("button", { name, exact: true });
    await button("マップを拡大").click();
    await button("マップの移動操作を表示").click();
    const start = await camera(page);
    for (const [name, x, y] of [
      ["右", 80, 0],
      ["下", 80, 80],
      ["左", 0, 80],
      ["上", 0, 0],
    ] as const) {
      await button(`マップの表示範囲を${name}に移動`).click();
      expect(await camera(page)).toEqual({
        ...start,
        left: start.left + x,
        top: start.top + y,
      });
    }
    await button("拡大縮小の操作に戻る").click();
    await expect(button("マップの表示をリセット")).toHaveAccessibleDescription(
      "現在の倍率 125パーセント",
    );
  });
});

test.describe("Map booth guide", () => {
  test.use({ mapBoothTour: true, serviceWorkers: "block" });

  test("waits for the drawing, explains a real booth, and remembers keyboard dismissal", async ({
    page,
  }, info) => {
    let releaseImage = () => {};
    const waitForImage = new Promise<void>((resolve) => {
      releaseImage = resolve;
    });
    await syntheticMap(page, { waitForImage });
    const path = "/map/?focus=AM-1&session=AM";
    await page.goto(path);
    await expect(
      map(page).getByRole("heading", { name: "会場マップ" }),
    ).toBeAttached();
    await expect(guide(page)).toBeHidden();
    expect(
      await page.evaluate((key) => localStorage.getItem(key), tourKey),
    ).toBeNull();
    releaseImage();
    await expect(guide(page)).toBeVisible();
    await expect(guide(page).getByRole("heading")).toBeFocused();
    await withinScreen(guide(page), page);
    await page.screenshot({ path: info.outputPath("map-guide-desktop.png") });
    await expect(booth(page)).toBeEnabled();
    const target = await booth(page).getAttribute("data-booth");
    const companyId = await booth(page).getAttribute("data-company-id");
    const companyName = requireValue(
      fixture().companies.find((company) => company.id === companyId),
    ).name;
    const before = await camera(page);
    const preview = map(page).getByRole("status", { name: "ポイント中の企業" });
    await page.keyboard.press("Tab");
    await expect(booth(page)).toBeFocused();
    await expect(preview).toHaveCount(0);
    await page.keyboard.press("Shift+Tab");
    await expect(
      guide(page).getByRole("button", { name: "わかった" }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(booth(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(guide(page)).toBeHidden();
    const restored = map(page).locator(`[data-booth="${target}"]`);
    await expect(restored).toBeFocused();
    await expect(restored).not.toHaveAttribute("aria-describedby");
    await expect(preview).toContainText(companyName);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(restored).toBeFocused();
    await restored.hover();
    await expect(preview).toContainText(companyName);
    await page.keyboard.press("Escape");
    await expect(preview).toHaveCount(0);
    await expect(restored).toBeFocused();
    expect(await camera(page)).toEqual(before);
    await expect(page).toHaveURL(path);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("region", { name: companyName, exact: true }),
    ).toBeVisible();
    await page.goto("/map/?session=AM");
    await expect(map(page).getByRole("img")).toBeVisible();
    await expect(guide(page)).toBeHidden();
    expect(
      await page.evaluate((key) => localStorage.getItem(key), tourKey),
    ).toBe("1");
  });

  for (const colorScheme of ["light", "dark"] as const) {
    test.describe(`Touch ${colorScheme}`, () => {
      test.use({
        viewport: { width: 320, height: 568 },
        isMobile: true,
        hasTouch: true,
        colorScheme,
      });
      test("fits the screen and opens company details from the highlighted number", async ({
        page,
      }, info) => {
        await syntheticMap(page);
        await page.goto("/map/?session=AM");
        await expect(guide(page)).toBeVisible();
        await withinScreen(guide(page), page);
        expect(
          await page
            .locator(".map-booth-tour .tour-highlight")
            .evaluate((highlight) => {
              const bounds = highlight.getBoundingClientRect();
              return Array.from(
                document.querySelectorAll(".venue-map-floating"),
              ).some((control) => {
                const rect = control.getBoundingClientRect();
                return (
                  rect.width > 0 &&
                  rect.height > 0 &&
                  bounds.left < rect.right &&
                  bounds.right > rect.left &&
                  bounds.top < rect.bottom &&
                  bounds.bottom > rect.top
                );
              });
            }),
        ).toBe(false);
        await page.screenshot({
          path: info.outputPath(`map-guide-${colorScheme}.png`),
        });
        const company = await booth(page).getAttribute("data-company-id");
        await booth(page).tap();
        await expect(guide(page)).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`company=${company}`));
        await expect(map(page)).toHaveAttribute("data-detail-open", "true");
      });
    });
  }

  test("also explains small booths at the initial zoom on narrow screens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await syntheticMap(page, { smallBooths: true });
    await page.goto("/map/?session=AM");
    await expect(guide(page)).toBeVisible();
    await expect(booth(page)).toBeEnabled();
    await expect(
      map(page).getByRole("button", { name: "マップの表示をリセット" }),
    ).toHaveAccessibleDescription("現在の倍率 100パーセント");
  });

  test("the close button restores focus without changing the camera", async ({
    page,
  }) => {
    await syntheticMap(page);
    await page.goto("/map/?session=AM");
    await expect(guide(page)).toBeVisible();
    const target = await booth(page).getAttribute("data-booth");
    const before = await camera(page);
    await guide(page)
      .getByRole("button", { name: "閉じる", exact: true })
      .click();
    await expect(map(page).locator(`[data-booth="${target}"]`)).toBeFocused();
    expect(await camera(page)).toEqual(before);
    await page.reload();
    await expect(map(page).getByRole("img")).toBeVisible();
    await expect(guide(page)).toBeHidden();
  });

  for (const options of [
    { empty: true },
    { noBooths: true },
    { noCompanies: true },
    { brokenImage: true },
  ]) {
    test(`does not mark the guide seen for unusable maps ${JSON.stringify(options)}`, async ({
      page,
    }) => {
      await syntheticMap(page, options);
      await page.goto("/map/?session=AM");
      if (options.empty)
        await expect(
          page.getByText("マップはまだ登録されていません。"),
        ).toBeVisible();
      else if (options.brokenImage)
        await expect(map(page).getByRole("alert")).toBeVisible();
      else await expect(map(page).getByRole("img")).toBeVisible();
      await expect(guide(page)).toBeHidden();
      expect(
        await page.evaluate((key) => localStorage.getItem(key), tourKey),
      ).toBeNull();
    });
  }

  test("defers for company details and embedded maps", async ({ page }) => {
    await syntheticMap(page);
    await page.goto("/search/?company=AM-1&session=AM");
    const dialog = page.getByRole("dialog", {
      name: "あおばテスト株式会社",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await dialog.locator("summary").filter({ hasText: "会場マップ" }).click();
    await expect(
      page.locator('.venue-map[data-mode="embedded"] img'),
    ).toBeVisible();
    await expect(guide(page)).toBeHidden();
    expect(
      await page.evaluate((key) => localStorage.getItem(key), tourKey),
    ).toBeNull();
    await page.goto("/map/?company=AM-1&session=AM");
    const detail = page.getByRole("region", {
      name: "あおばテスト株式会社",
      exact: true,
    });
    await expect(detail).toBeVisible();
    await expect(map(page).getByRole("img")).toBeVisible();
    await expect(guide(page)).toBeHidden();
    expect(
      await page.evaluate((key) => localStorage.getItem(key), tourKey),
    ).toBeNull();
    await detail.getByRole("button", { name: "企業情報を閉じる" }).click();
    await expect(guide(page)).toBeVisible();
  });

  test.describe("Existing guides", () => {
    test.use({ firstVisitTour: true });
    test("waits for roster and navigation guides and keeps the user's zoom and pan", async ({
      page,
    }) => {
      await syntheticMap(page, { roster: null });
      await page.goto("/map/?session=AM");
      const roster = page.getByRole("dialog", { name: "名簿番号の設定" });
      await expect(roster).toBeVisible();
      await expect(guide(page)).toBeHidden();
      await roster.getByRole("button", { name: "あとで" }).click();
      const firstGuide = page.getByRole("region", {
        name: "ガイドツアー",
        exact: true,
      });
      await expect(firstGuide).toBeVisible();
      await expect(map(page).getByRole("img")).toBeVisible();
      await expect(guide(page)).toBeHidden();
      // Establish a camera before the map guide is allowed to mount.
      await map(page)
        .getByRole("button", { name: "マップを拡大", exact: true })
        .evaluate((button) => (button as HTMLButtonElement).click());
      await expect(
        map(page).getByRole("button", { name: "マップの表示をリセット" }),
      ).toHaveAccessibleDescription("現在の倍率 125パーセント");
      await map(page)
        .locator(".venue-map-viewport")
        .evaluate((element) => {
          element.scrollLeft += 8;
          element.scrollTop -= 40;
        });
      const before = await camera(page);
      await firstGuide.getByRole("button", { name: "スキップ" }).click();
      await expect(guide(page)).toBeVisible();
      expect(await camera(page)).toEqual(before);
      await expect(page).toHaveURL("/map/?session=AM");
      await guide(page).getByRole("button", { name: "わかった" }).click();
      expect(await camera(page)).toEqual(before);
    });
  });
});
