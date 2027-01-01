import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  renameSync,
  rmSync,
  mkdtempSync,
  symlinkSync,
  copyFileSync,
} from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";

if (process.platform !== "darwin") throw Error("El lanzador requiere macOS.");
const portable = process.argv.includes("--dmg");
const base = portable ? tmpdir() : join(homedir(), "Applications");
mkdirSync(base, { recursive: true });
const app = join(base, "Heirloom Studio.app");
const config = "Contents/Resources/local.json";
if (
  !portable &&
  existsSync(app) &&
  (!existsSync(join(app, config)) ||
    JSON.parse(readFileSync(join(app, config), "utf8")).root !== process.cwd())
)
  throw Error(
    "Ya hay otra aplicación llamada Heirloom Studio. No se ha sustituido.",
  );
const tmp = mkdtempSync(join(base, ".heirloom-"));
const staging = join(tmp, "Volume");
const build = join(staging, "Heirloom Studio.app");
const resources = join(build, "Contents/Resources");
const run = (bin, args, cwd = process.cwd()) =>
  execFileSync(bin, args, { cwd, stdio: "inherit" });
try {
  const version = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  mkdirSync(join(build, "Contents/MacOS"), { recursive: true });
  mkdirSync(resources, { recursive: true });
  writeFileSync(
    join(build, config),
    JSON.stringify(
      portable
        ? { version }
        : {
            version,
            root: process.cwd(),
            node: process.execPath,
            path: process.env.PATH,
          },
    ),
    { mode: 0o644 },
  );
  writeFileSync(
    join(build, "Contents/Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "https://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Heirloom Studio</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleExecutable</key><string>Studio</string>
<key>CFBundleIdentifier</key><string>dev.computin.heirloomstudio</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>2</string>
<key>CFBundleShortVersionString</key><string>0.2.0</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>LSUIElement</key><true/>
</dict></plist>`,
  );
  const icons = join(tmp, "AppIcon.iconset");
  mkdirSync(icons);
  run("xcrun", ["swift", "mac/Icon.swift", icons]);
  run("iconutil", ["-c", "icns", icons, "-o", join(resources, "AppIcon.icns")]);
  copyFileSync("mac/Studio.swift", join(tmp, "main.swift"));
  run("xcrun", [
    "swiftc",
    "-swift-version",
    "5",
    "-target",
    process.arch === "arm64"
      ? "arm64-apple-macosx13.0"
      : "x86_64-apple-macosx13.0",
    join(tmp, "main.swift"),
    "mac/Photos.swift",
    "mac/Runtime.swift",
    "-o",
    join(build, "Contents/MacOS/Studio"),
  ]);
  const screen = join(build, "Contents/MacOS/HeirloomTV");
  run("xcrun", [
    "swiftc",
    "-swift-version",
    "5",
    "-target",
    process.arch === "arm64"
      ? "arm64-apple-macosx13.0"
      : "x86_64-apple-macosx13.0",
    "mac/Screen.swift",
    "-o",
    screen,
  ]);
  run("codesign", ["-s", "-", "--force", screen]);
  run("codesign", ["--verify", "--strict", screen]);
  if (portable) {
    // Do not package the working checkout, its dotenv file or its existing modules.
    const root = join(tmp, "source");
    mkdirSync(root);
    run("git", [
      "archive",
      "--output=" + join(tmp, "source.tar"),
      "HEAD",
      "src",
      "public",
      "mac/locations.mjs",
      "scripts/agent.ts",
      "scripts/archive.ts",
      "scripts/chapters.ts",
      "scripts/tv.ts",
      "docs/architecture/television.md",
      "docs/roadmap-tv.md",
      "docs/portability.md",
      "docs/agentes-cli.md",
      "docs/director.md",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "vite.config.ts",
      "tsconfig.json",
    ]);
    run("tar", ["-xf", join(tmp, "source.tar"), "-C", root]);
    run("pnpm", ["install", "--frozen-lockfile"], root);
    run("tar", ["-czf", join(resources, "studio.tar.gz"), "-C", root, "."]);
    symlinkSync("/Applications", join(staging, "Aplicaciones"));
    writeFileSync(
      join(staging, "Antes de abrir.txt"),
      "Instala Node 24 y FFmpeg con zscale, tonemap, drawtext, blurdetect y libx264. Bloodshot 0.1.1 es opcional. Arrastra Heirloom Studio a Aplicaciones. Es una compilación de prueba sin notarización de Apple. Si macOS la bloquea usa pnpm mac:install desde el proyecto. No desactives las protecciones del sistema.\n",
    );
  }
  run("codesign", ["-s", "-", "--force", build]);
  run("codesign", ["--verify", "--strict", build]);
  if (portable) {
    mkdirSync("dist", { recursive: true });
    const dmg = join(
      process.cwd(),
      "dist",
      "Heirloom-Studio-" + process.arch + ".dmg",
    );
    run("hdiutil", [
      "create",
      "-ov",
      "-fs",
      "HFS+",
      "-volname",
      "Heirloom Studio",
      "-srcfolder",
      staging,
      "-format",
      "UDZO",
      dmg,
    ]);
    run("hdiutil", ["verify", dmg]);
    console.log("Imagen verificada", dmg);
  } else {
    const previous = join(tmp, "old.app");
    if (existsSync(app)) renameSync(app, previous);
    try {
      renameSync(build, app);
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, app);
      throw error;
    }
    console.log("Instalado en", app);
  }
} finally {
  if (!existsSync(join(tmp, "old.app")) || existsSync(app))
    rmSync(tmp, { recursive: true, force: true });
}
