// Run from inside the unpacked CI app via stdin, without a real Google account.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { Entry } from "@napi-rs/keyring";
import { editGoogle, scriptFor } from "./src/server/google/macos.ts";
import {
  googleStatus,
  agentSetting,
  geminiSetting,
} from "./src/server/google/credentials.ts";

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
    "setAgentGoogle",
    "setAgentOpenAI",
    "removeAgentGoogle",
    "removeAgentOpenAI",
  ]) {
    execFileSync("/usr/bin/osacompile", [
      "-o",
      join(process.env.RUNNER_TEMP, action + ".scpt"),
      "-e",
      scriptFor(action),
    ]);
  }
  await editGoogle("setGemini", redirect, vault, async () => fake);
  await editGoogle(
    "setAgentGoogle",
    redirect,
    vault,
    async () => fake + "-chat",
  );
  await editGoogle("setAgentOpenAI", redirect, vault, async () => "sk-" + fake);
  assert.equal(agentSetting("gemini", vault).value, fake + "-chat");
  assert.equal(agentSetting("openai", vault).value, "sk-" + fake);
  assert.equal(geminiSetting(vault).value, fake);
  await editGoogle("removeAgentGoogle", redirect, vault, async () => "ok");
  await editGoogle("removeAgentOpenAI", redirect, vault, async () => "ok");
  assert.equal(agentSetting("gemini", vault).source, "missing");
  assert.equal(agentSetting("openai", vault).source, "missing");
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
  for (const key of ["photos", "gemini", "agent-gemini", "agent-openai"])
    if (vault(key).getPassword()) vault(key).deletePassword();
}
