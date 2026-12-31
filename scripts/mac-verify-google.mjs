// Run from inside the unpacked CI app via stdin, without a real Google account.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Entry } from "@napi-rs/keyring";
import { editGoogle, scriptFor } from "./src/server/google/macos.ts";
import { googleStatus } from "./src/server/google/credentials.ts";

assert.equal(process.env.GITHUB_ACTIONS, "true");
assert.equal(process.platform, "darwin");
const service = "dev.computin.heirloomstudio.ci." + randomUUID();
const vault = (key) => new Entry(service, key);
const redirect = "http://127.0.0.1:3000/api/google-photos";
const fake = randomUUID();
try {
  for (const action of [
    "setPhotos",
    "setGemini",
    "removePhotos",
    "removeGemini",
  ]) {
    execFileSync("/usr/bin/osacompile", [
      "-o",
      join(process.env.RUNNER_TEMP, action + ".scpt"),
      "-e",
      scriptFor(action),
    ]);
  }
  await editGoogle("setGemini", redirect, vault, async () => fake);
  await editGoogle("setPhotos", redirect, vault, async () =>
    JSON.stringify({
      installed: {
        client_id: "test.apps.googleusercontent.com",
        client_secret: fake,
      },
    }),
  );
  const status = googleStatus(redirect, vault);
  assert.equal(status.gemini, "keychain");
  assert.equal(status.photos, "keychain");
  assert.equal(status.kind, "installed");
  assert.equal(JSON.stringify(status).includes(fake), false);
  console.log(
    "Diálogos compilados y Llavero verificado con credenciales ficticias.",
  );
} finally {
  for (const key of ["photos", "gemini"]) vault(key).deletePassword();
}
