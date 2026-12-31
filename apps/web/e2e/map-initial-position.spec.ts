import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";

const API = "http://127.0.0.1:3371";
const UI = "http://127.0.0.1:3300";
const objectImage =
  /^http:\/\/127\.0\.0\.1:3373\/synthetic-guidance-documents\/floor-(?:a\.png|b\.svg)(?:\?|$)/;

async function login(page: Page) {
  await page.goto("/map/?session=AM");
  await page
    .getByRole("button", {
      name: "学校のメールアドレスでログイン",
      exact: true,
    })
    .click();
  await page.getByLabel("検証アカウント").selectOption("map");
  await page
    .getByRole("button", { name: "検証用アカウントで続ける", exact: true })
    .click();
  await page.waitForURL((url) => url.origin === UI);
  const preferences = await (
    await page.request.get(`${API}/api/preferences`)
  ).json();
  if (preferences.roster_number === null) {
    const dialog = page.getByRole("dialog", {
      name: "名簿番号の設定",
      exact: true,
    });
    await dialog
      .getByRole("spinbutton", { name: "名簿番号", exact: true })
      .fill("7");
    await dialog.getByRole("button", { name: "保存する", exact: true }).click();
    await expect(dialog).not.toBeVisible();
  }
  await expect(
    page.getByRole("heading", { name: "会場マップ", level: 1 }),
  ).toBeVisible();
}

async function drawingGeometry(viewport: Locator) {
  return viewport.evaluate((element) => {
    const image = element.querySelector("img");
    if (!image?.complete || !image.naturalWidth) return null;
    const imageBounds = image.getBoundingClientRect();
    const bounds = element.getBoundingClientRect();
    const content = {
      left: bounds.left + element.clientLeft,
      top: bounds.top + element.clientTop,
      width: element.clientWidth,
      height: element.clientHeight,
    };
    return {
      centerX:
        imageBounds.left +
        imageBounds.width / 2 -
        (content.left + content.width / 2),
      centerY:
        imageBounds.top +
        imageBounds.height / 2 -
        (content.top + content.height / 2),
      fits:
        imageBounds.left >= content.left - 2 &&
        imageBounds.right <= content.left + content.width + 2 &&
        imageBounds.top >= content.top - 2 &&
        imageBounds.bottom <= content.top + content.height + 2,
      aspect: imageBounds.width / imageBounds.height,
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      left: element.scrollLeft,
      top: element.scrollTop,
    };
  });
}

async function expectCentered(viewport: Locator) {
  await expect
    .poll(async () => {
      const geometry = await drawingGeometry(viewport);
      return Boolean(
        geometry &&
          Math.abs(geometry.centerX) <= 2 &&
          Math.abs(geometry.centerY) <= 2 &&
          geometry.fits,
      );
    })
    .toBe(true);
  const geometry = await drawingGeometry(viewport);
  expect(geometry?.naturalWidth).toBe(100);
  expect(geometry?.naturalHeight).toBe(100);
  expect(geometry?.aspect).toBeCloseTo(1, 2);
}

async function settlePaint(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

test.describe("Map controls in a short phone viewport", () => {
  test.use({
    viewport: { width: 402, height: 682 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    serviceWorkers: "block",
  });

  test("both floor names fit on one line and can switch floors", async ({
    page,
  }) => {
    await page.route(`${API}/api/guidance`, async (route) => {
      const response = await route.fetch();
      const guidance = await response.json();
      for (const document of guidance.documents) {
        if (document.id === "floor-a") document.title = "1F アリーナ";
        if (document.id === "floor-b") document.title = "2F 昼食休憩室";
      }
      await route.fulfill({ response, json: guidance });
    });
    await login(page);
    const switcher = page.getByRole("group", { name: "会場マップの切り替え" });
    const first = switcher.getByRole("button", { name: "1F アリーナ" });
    const second = switcher.getByRole("button", { name: "2F 昼食休憩室" });
    const oneLine = (button: Locator) =>
      button.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const bounds = element.getBoundingClientRect();
        const [line, ...overflow] = Array.from(text.getClientRects());
        return Boolean(
          line &&
            overflow.length === 0 &&
            line.left >= bounds.left &&
            line.right <= bounds.right,
        );
      });
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await expect.poll(() => oneLine(first)).toBe(true);
    await expect.poll(() => oneLine(second)).toBe(true);
    expect((await first.boundingBox())?.y).toBe(
      (await second.boundingBox())?.y,
    );
    await second.tap();
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("img", { name: "2F 昼食休憩室" }),
    ).toBeVisible();
  });

  test("booth selection slides the detail panel in and the search panel out", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await login(page);
    const map = page.locator('.venue-map[data-mode="fullscreen"]');
    const searchPanel = map.locator(".venue-map-search-panel");
    const search = map.getByRole("searchbox", { name: "名前・ブース番号" });
    const booth = map.getByRole("button", { name: /午前 ブース 1 / });
    const details = map.getByRole("region", { name: "架空あおばソフト" });
    await expect(search).toBeVisible();
    await expect(booth).toBeVisible();
    const unselected = await booth.evaluate(
      (node) => getComputedStyle(node).backgroundColor,
    );
    await map.evaluate((element) => {
      (element as HTMLElement).addEventListener("animationstart", (event) => {
        if (event.animationName === "map-detail-enter")
          element.setAttribute("data-detail-animated", "true");
      });
    });
    await searchPanel.evaluate((element) => {
      (element as HTMLElement).addEventListener("transitionrun", (event) => {
        if (event.propertyName === "translate")
          element.setAttribute("data-search-animated", "true");
      });
    });
    await booth.tap();
    await expect(details).toBeVisible();
    await expect(map).toHaveAttribute("data-detail-animated", "true");
    await expect(searchPanel).toHaveAttribute("data-search-animated", "true");
    await expect(searchPanel).toHaveAttribute("inert", "");
    await expect(searchPanel).toBeHidden();
    await expect(booth).toHaveAttribute("aria-pressed", "true");
    await expect(booth).not.toHaveCSS("background-color", unselected);
    await details.getByRole("button", { name: "企業情報を閉じる" }).tap();
    await expect(details).toHaveCount(0);
    await expect(search).toBeVisible();
    await expect(booth).toHaveAttribute("aria-pressed", "true");
    await expect(booth).not.toHaveCSS("background-color", unselected);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await booth.tap();
    await expect(details.locator(".map-company-panel-surface")).toHaveCSS(
      "animation-name",
      "none",
    );
    await expect(searchPanel).toBeHidden();
  });
});

for (const size of [
  { width: 1900, height: 950 },
  { width: 390, height: 844 },
]) {
  test.describe(`Known map dimensions at ${size.width}×${size.height}`, () => {
    test.use({
      viewport: size,
      isMobile: size.width < 640,
      hasTouch: size.width < 640,
    });

    test("delayed drawing centers at 100%, respects panning, and restores centered cached floors and visible deep links", async ({
      page,
      context,
      browserName,
    }, info) => {
      test.setTimeout(60_000);
      // Only delay real SigV4 object requests. Authentication, Go metadata,
      // image bytes and signature validation all remain the real E2E services.
      // WebKit may bypass routing once a native worker controls the document;
      // its server-supplied metadata and native asynchronous image load remain.
      let delayed = 0;
      if (browserName === "chromium") {
        await page.route(objectImage, async (route) => {
          delayed++;
          await new Promise((resolve) => setTimeout(resolve, 150));
          await route.continue();
        });
      }
      const wasmResponse = page.waitForResponse(
        /\/wasm\/venue-map-core\.[a-f0-9]{16}\.wasm$/,
      );
      await login(page);
      const metadata = await (
        await page.request.get(`${API}/api/guidance`)
      ).json();
      const maps = metadata.documents.filter(
        (document: { kind: string }) => document.kind === "map",
      );
      expect(maps).toHaveLength(2);
      for (const document of maps) {
        expect(document.image_width).toBe(100);
        expect(document.image_height).toBe(100);
      }
      const map = page.locator('.venue-map[data-mode="fullscreen"]');
      await expect(map).toHaveAttribute("data-map-engine", "wasm");
      const wasm = await wasmResponse;
      expect(wasm.status()).toBe(200);
      expect(wasm.headers()["content-type"]).toContain("application/wasm");
      expect([...(await wasm.body()).subarray(0, 4)]).toEqual([
        0, 97, 115, 109,
      ]);
      const policy = await page
        .locator('meta[http-equiv="Content-Security-Policy"]')
        .getAttribute("content");
      expect(policy).toContain("'wasm-unsafe-eval'");
      expect(policy).not.toContain("'unsafe-eval'");
      const viewport = map.getByRole("region", {
        name: "操作できる会場マップ",
        exact: true,
      });
      const reset = map.getByRole("button", {
        name: "マップの表示をリセット",
        exact: true,
      });
      const first = map.getByRole("img", {
        name: "検証1階マップ",
        exact: true,
      });
      await expect(first).toBeVisible();
      await expect(reset).toHaveAccessibleDescription(
        "現在の倍率 100パーセント",
      );
      // No reset, scrollIntoView or selected-company effect precedes this check.
      await expectCentered(viewport);
      if (browserName === "chromium") expect(delayed).toBeGreaterThan(0);

      await viewport.focus();
      const beforePan = await viewport.evaluate((element) => ({
        left: element.scrollLeft,
        top: element.scrollTop,
      }));
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowDown");
      const panned = await viewport.evaluate((element) => ({
        left: element.scrollLeft,
        top: element.scrollTop,
      }));
      expect(panned.left).toBeGreaterThan(beforePan.left + 20);
      expect(panned.top).toBeGreaterThan(beforePan.top + 20);
      // A repeated image completion notification must retain the user's view.
      await first.dispatchEvent("load");
      await settlePaint(page);
      expect(
        await viewport.evaluate((element) => element.scrollLeft),
      ).toBeCloseTo(panned.left, 1);
      expect(
        await viewport.evaluate((element) => element.scrollTop),
      ).toBeCloseTo(panned.top, 1);
      await reset.click();
      await expectCentered(viewport);

      const previousSource = await first.getAttribute("src");
      await map
        .getByRole("button", { name: "検証2階マップ", exact: true })
        .click();
      const second = map.getByRole("img", {
        name: "検証2階マップ",
        exact: true,
      });
      await expect(second).toBeVisible();
      await expect(second).not.toHaveAttribute("src", previousSource ?? "");
      await expectCentered(viewport);
      const vectorCanvas = map.locator(".venue-map-canvas[data-vector]");
      await expect(vectorCanvas).toBeVisible();
      await expect(map).toHaveAttribute("data-themed", "true");
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(second).toHaveCSS("color-scheme", "dark");
      await expect(second).toHaveCSS("filter", "none");
      const legendToggle = map.getByRole("button", {
        name: "凡例",
        exact: true,
      });
      await legendToggle.click();
      const legend = map.getByRole("list", { name: "マップの凡例" });
      await expect(legend.getByRole("listitem")).toHaveText([
        "昼食休憩室",
        "出入口・階段・トイレ",
        "立ち入り不可",
      ]);
      await legendToggle.click();
      const initialVectorWidth = await second.evaluate(
        (image) => image.clientWidth,
      );
      const entrance = map.getByText("検証用の入口", { exact: true });
      await expect(entrance).toBeVisible();
      const stairs = map.getByRole("button", {
        name: "階段で検証1階マップへ移動",
        exact: true,
      });
      const stairsIcon = stairs.locator(".venue-map-marker-icon");
      const entranceIcon = map.locator(
        '[data-icon="door"] .venue-map-marker-icon',
      );
      await expect(stairsIcon).toBeVisible();
      const stairSize = await stairsIcon.boundingBox();
      const doorSize = await entranceIcon.boundingBox();
      const hitArea = await stairs.boundingBox();
      expect(stairSize?.width).toBe(doorSize?.width);
      expect(stairSize?.height).toBe(doorSize?.height);
      expect(hitArea?.width).toBeGreaterThan(stairSize?.width ?? 0);
      expect(hitArea?.height).toBeGreaterThan(stairSize?.height ?? 0);
      const labelWidth = (await entrance.boundingBox())?.width;
      await map
        .getByRole("button", { name: "マップを拡大", exact: true })
        .click();
      await expect
        .poll(() => second.evaluate((image) => image.clientWidth))
        .toBeGreaterThan(initialVectorWidth);
      await expect(vectorCanvas).toHaveCSS("transform", "none");
      expect((await entrance.boundingBox())?.width).toBeCloseTo(
        labelWidth ?? 0,
      );
      await reset.click();
      await expectCentered(viewport);
      await stairs.click();
      await expect(first).toBeVisible();
      await expectCentered(viewport);
      await expect(
        page.getByRole("status", { name: "オフライン用データ", exact: true }),
      ).toHaveAttribute("data-state", "ready");
      await page.waitForFunction(() =>
        Boolean(navigator.serviceWorker.controller),
      );
      await page.screenshot({ path: info.outputPath("initial-online.png") });

      try {
        await context.setOffline(true);
        await page.reload();
        await expect(
          page.getByRole("status", { name: "オフライン用データ", exact: true }),
        ).toHaveAttribute("data-offline", "true");
        await expect(first).toBeVisible();
        await expect(map).toHaveAttribute("data-map-engine", "wasm");
        await expect(reset).toHaveAccessibleDescription(
          "現在の倍率 100パーセント",
        );
        await expectCentered(viewport);
        await map
          .getByRole("button", { name: "検証2階マップ", exact: true })
          .click();
        await expect(second).toBeVisible();
        await expect(entrance).toBeVisible();
        await expect(
          map.getByRole("button", {
            name: "階段で検証1階マップへ移動",
            exact: true,
          }),
        ).toBeVisible();
        await expect(vectorCanvas).toBeVisible();
        await expect(map).toHaveAttribute("data-themed", "true");
        await expectCentered(viewport);
        await page.goto("/map/?session=AM&focus=AM-1");
        await expect(first).toBeVisible();
        await expect(map).toHaveAttribute("data-map-engine", "wasm");
        await expect(reset).toHaveAccessibleDescription(
          "現在の倍率 100パーセント",
        );
        const selected = map.getByRole("button", {
          name: "午前 ブース 1 架空あおばソフト",
          exact: true,
        });
        await expect(selected).toHaveAttribute("data-selected", "true");
        await expect(selected).toHaveCSS("box-shadow", "none");
        await expect(selected).toHaveCSS("outline-style", "none");
        await expect(selected).toBeInViewport({ ratio: 1 });
        expect(
          await selected.evaluate((button) => {
            const bounds = button.getBoundingClientRect();
            const top = document.elementFromPoint(
              bounds.left + bounds.width / 2,
              bounds.top + bounds.height / 2,
            );
            return Boolean(top && button.contains(top));
          }),
        ).toBe(true);
        await expect(
          page.getByRole("region", { name: "架空あおばソフト", exact: true }),
        ).toHaveCount(0);
        await page.screenshot({
          path: info.outputPath("initial-cached-focus.png"),
        });
      } finally {
        await context.setOffline(false);
      }
    });
  });
}

test.describe("Map engine resilience", () => {
  // Exercise an unavailable Wasm download rather than a service-worker hit.
  test.use({ serviceWorkers: "block" });

  test("a failed Wasm download retains an interactive map and accessible booth details", async ({
    page,
  }) => {
    let failedDownloads = 0;
    await page.route(/\/wasm\/venue-map-core\.[a-f0-9]{16}\.wasm$/, (route) => {
      failedDownloads++;
      return route.abort("failed");
    });
    await login(page);
    const map = page.locator('.venue-map[data-mode="fullscreen"]');
    await expect(map).toHaveAttribute("data-map-engine", "javascript");
    await expect(
      map.getByRole("img", { name: "検証1階マップ", exact: true }),
    ).toBeVisible();
    await expect.poll(() => failedDownloads).toBeGreaterThan(0);
    const viewport = map.getByRole("region", {
      name: "操作できる会場マップ",
      exact: true,
    });
    await viewport.focus();
    await page.keyboard.press("+");
    await expect(
      map.getByRole("button", { name: "マップの表示をリセット", exact: true }),
    ).toHaveAccessibleDescription("現在の倍率 125パーセント");
    const booth = map.getByRole("button", {
      name: "午前 ブース 1 架空あおばソフト",
      exact: true,
    });
    await booth.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("region", { name: "架空あおばソフト", exact: true }),
    ).toBeVisible();
    await expect(map).toHaveAttribute("data-map-engine", "javascript");
  });
});
