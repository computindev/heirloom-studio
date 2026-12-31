import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
if (process.platform !== "darwin") throw Error("El lanzador requiere macOS.");
const base = join(homedir(), "Applications");
mkdirSync(base, { recursive: true });
const app = join(base, "Heirloom Studio.app");
const config = "Contents/Resources/local.json";
if (
  existsSync(app) &&
  (!existsSync(join(app, config)) ||
    JSON.parse(readFileSync(join(app, config), "utf8")).root !== process.cwd())
)
  throw Error(
    "Ya hay otra aplicación llamada Heirloom Studio. No se ha sustituido.",
  );
const tmp = mkdtempSync(join(base, ".heirloom-"));
const build = join(tmp, "Heirloom Studio.app");
try {
  mkdirSync(join(build, "Contents/MacOS"), { recursive: true });
  mkdirSync(join(build, "Contents/Resources"));
  writeFileSync(
    join(build, config),
    JSON.stringify({
      root: process.cwd(),
      node: process.execPath,
      path: process.env.PATH,
    }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(build, "Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Heirloom Studio</string>
<key>CFBundleExecutable</key><string>Studio</string>
<key>CFBundleIdentifier</key><string>dev.computin.heirloomstudio</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
</dict></plist>`,
  );
  execFileSync(
    "xcrun",
    [
      "swiftc",
      "-swift-version",
      "5",
      "mac/Studio.swift",
      "-o",
      join(build, "Contents/MacOS/Studio"),
    ],
    { stdio: "inherit" },
  );
  execFileSync("codesign", ["-s", "-", "--force", build], { stdio: "inherit" });
  const previous = join(tmp, "old.app");
  if (existsSync(app)) renameSync(app, previous);
  try {
    renameSync(build, app);
  } catch (err) {
    if (existsSync(previous)) renameSync(previous, app);
    throw err;
  }
  console.log("Instalado en", app);
} finally {
  if (!existsSync(join(tmp, "old.app")) || existsSync(app))
    rmSync(tmp, { recursive: true, force: true });
}
