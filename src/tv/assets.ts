import { build } from "vite";
import { fileURLToPath } from "node:url";

// Compile each client separately. Only these in-memory product assets are
// reachable over HTTP. No source tree, public/ mount, dev server or HMR.
export async function bundle(entry: "receiver" | "owner") {
  const result = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    root: fileURLToPath(new URL(".", import.meta.url)),
    logLevel: "error",
    build: {
      write: false,
      target: "es2021",
      assetsInlineLimit: 0,
      rollupOptions: {
        input: fileURLToPath(new URL(entry + ".tsx", import.meta.url)),
      },
    },
  });
  if (Array.isArray(result) || !("output" in result)) throw Error();
  const assets = new Map<string, { body: string | Uint8Array; type: string }>();
  let head = "";
  for (const item of result.output) {
    const path = "/" + item.fileName;
    if (item.type === "chunk") {
      assets.set(path, { body: item.code, type: "text/javascript" });
      if (item.isEntry)
        head += '<script type="module" src="' + path + '"></script>';
    } else if (path.endsWith(".css")) {
      assets.set(path, { body: item.source, type: "text/css" });
      head += '<link rel="stylesheet" href="' + path + '">';
    } else if (path.endsWith(".woff2") || path.endsWith(".woff")) {
      assets.set(path, {
        body: item.source,
        type: path.endsWith("2") ? "font/woff2" : "font/woff",
      });
    }
  }
  assets.set("/", {
    body: `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Heirloom TV</title>${head}</head><body><div id="app"></div></body></html>`,
    type: "text/html; charset=utf-8",
  });
  return assets;
}
