import { readFile, writeFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { startOfflineWorker } from "./offline-worker.mjs";

const pages = ["", "search", "favorites", "schedule", "documents", "map"];
export async function generateOfflineShell(root) {
  // Public canonical routes are served from these files by Cloudflare's URL
  // rewrites. Fetching /index.html instead redirects and is correctly rejected
  // by the worker's redirect:error policy during installation.
  const paths = pages.map((page) => ({
    path: page ? `/${page}/` : "/",
    file: page ? `/${page}/index.html` : "/index.html",
  }));
  // The static App Router reads these public Flight files for client
  // navigation. Only the generated files under the known guidance routes
  // belong to the shell.
  for (const page of pages) {
    const prefix = page ? `/${page}/` : "/";
    const files = await readdir(resolve(root, page), { withFileTypes: true });
    if (!files.some((item) => item.name === "index.txt" && item.isFile()))
      throw new Error(`Missing static route payload: ${prefix}index.txt`);
    for (const item of files) {
      if (
        item.name !== "index.txt" &&
        !/^__next\.[A-Za-z0-9_.!-]+\.txt$/.test(item.name)
      )
        continue;
      if (item.isSymbolicLink())
        throw new Error("Offline shell symlinks are forbidden");
      if (!item.isFile()) continue;
      const file = `${prefix}${item.name}`;
      paths.push({ path: file, file });
    }
  }
  paths.push({ path: "/taskly-logo.svg", file: "/taskly-logo.svg" });
  async function collect(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, item.name);
      if (item.isSymbolicLink())
        throw new Error("Offline shell symlinks are forbidden");
      if (item.isDirectory()) await collect(path);
      else if (
        item.isFile() &&
        /\.(js|css|woff2?|svg|png|wasm)$/.test(item.name)
      ) {
        const file = `/${relative(root, path).replaceAll("\\", "/")}`;
        paths.push({ path: file, file });
      }
    }
  }
  await collect(resolve(root, "_next/static"));
  // The camera kernel is a public build asset, never a private venue drawing.
  // Older fixtures/builds need no WASM, so absence of this directory is valid.
  try {
    await collect(resolve(root, "wasm"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const assets = await Promise.all(
    paths
      .sort((a, b) => a.path.localeCompare(b.path))
      .map(async ({ path, file }) => ({
        path,
        sha256: createHash("sha256")
          .update(await readFile(resolve(root, `.${file}`)))
          .digest("hex"),
      })),
  );
  const routes = pages.flatMap((page) => {
    const route = page ? `/${page}/` : "/";
    const file = `${route}index.html`;
    return [
      [route, route],
      [file, route],
      ...(page ? [[`/${page}`, route]] : []),
    ];
  });
  const runtime = startOfflineWorker.toString();
  const revision = createHash("sha256")
    .update(JSON.stringify({ assets, routes, runtime }))
    .digest("hex");
  await writeFile(
    resolve(root, "offline-worker.js"),
    `// Public static shell only; no account data or API responses.\n(${runtime})(self,${JSON.stringify({ revision, assets, routes })});\n`,
  );
  return { revision, assets, routes };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await generateOfflineShell(resolve(process.argv[2] || "apps/web/out"));
