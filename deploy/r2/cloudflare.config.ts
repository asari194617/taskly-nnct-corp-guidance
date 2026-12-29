import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "taskly-nnct-corp-guidance-2026-ui",
    compatibilityDate: "2026-12-22",
    entrypoint: "./discovery.mjs",
    workersDev: false,
    previewUrls: false,
    // The existing zone rewrite serves the canonical URL from index.html.
    assets: {
      htmlHandling: "none",
      notFoundHandling: "404-page",
      runWorkerFirst: [
        "/",
        "/index.html",
        "/.well-known/*",
        "/robots.txt",
        "/sitemap.xml",
      ],
    },
    env: { ASSETS: bindings.assets() },
    triggers: [
      triggers.fetch({
        pattern: "nnct-corp-guidance-2026.taskly.iy0306.com/*",
        zone: "iy0306.com",
      }),
    ],
  },
});
