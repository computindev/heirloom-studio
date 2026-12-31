import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

// Preserve paths relative to the data folder when opening an installed build.
// No .env values other than these two local paths enter the launcher's output.
const home = resolve(process.argv[2]);
const config = resolve(home, ".env");
const env = existsSync(config) ? parse(readFileSync(config)) : {};
process.stdout.write(
  JSON.stringify({
    IMPORT_ROOT: resolve(
      home,
      process.env.IMPORT_ROOT || env.IMPORT_ROOT || "imports",
    ),
    WORKSPACE_ROOT: resolve(
      home,
      process.env.WORKSPACE_ROOT || env.WORKSPACE_ROOT || "workspace",
    ),
    DOTENV_CONFIG_PATH: config,
  }),
);
