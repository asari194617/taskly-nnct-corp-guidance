import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

const assets = process.env.GUIDANCE_ASSETS_DIR;
if (!assets || !existsSync(resolve(assets, "index.html"))) {
  throw new Error("Set GUIDANCE_ASSETS_DIR to the prepared guidance assets");
}

export default defineConfig({
  publicDir: assets,
  build: { outDir: ".cloudflare/dist" },
  plugins: [cloudflare()],
});
