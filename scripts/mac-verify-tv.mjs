// Run via stdin from the extracted Studio version. The caller supplies an
// empty scratch parent and removes it after this process and its TV exit.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { activeManager, ownerAddress } from "./src/tv/ports.ts";

const data = join(process.env.TV_TEST_HOME, "Biblioteca");
mkdirSync(data);
writeFileSync(
  join(data, ".env"),
  'WORKSPACE_ROOT="Mis películas"\nIMPORT_ROOT=Entradas\nTV_LAN_IPV4=invalid\n',
);
const paths = JSON.parse(
  execFileSync(process.execPath, ["mac/locations.mjs", data], {
    env: { PATH: process.env.PATH },
    encoding: "utf8",
  }),
);
Object.assign(process.env, paths, {
  TV_OWNER_PORT: process.env.TV_TEST_OWNER_PORT ?? "3240",
  TV_PORT: process.env.TV_TEST_PORT ?? "3241",
  TV_LAN_IPV4: "invalid",
  HEIRLOOM_AGENT_OPENAI_API_KEY: "synthetic",
});

const { activateManager, checkManager, tvEnvironment } =
  await import("./src/server/functions/tv.server.ts");
const root = realpathSync(join(data, "Mis películas"));
const env = tvEnvironment();
assert.equal(env.WORKSPACE_ROOT, root);
assert.equal(env.IMPORT_ROOT, realpathSync(join(data, "Entradas")));
assert.equal(env.DOTENV_CONFIG_PATH, devNull);
assert.equal("HEIRLOOM_AGENT_OPENAI_API_KEY" in env, false);

const local = "http://127.0.0.1:3951";
const request = new Request(local, {
  method: "POST",
  headers: { origin: local },
});
for (const forbidden of [
  new Request(local),
  new Request(local, { method: "POST" }),
  new Request(local, {
    method: "POST",
    headers: { origin: "http://localhost:3951" },
  }),
])
  assert.throws(() => activateManager(forbidden));
assert.deepEqual(await checkManager(new Request(local)), { state: "off" });
const store = join(root, ".television", "access.sqlite");
assert.equal(existsSync(store), false);

// A failed receiver bind must release the owner port and permit a retry.
const receiverPort = process.env.TV_PORT;
process.env.TV_PORT = process.env.TV_OWNER_PORT;
assert.deepEqual(await activateManager(request), { state: "failed" });
assert.deepEqual(await checkManager(new Request(local)), { state: "off" });
process.env.TV_PORT = receiverPort;

const [first, second] = await Promise.all([
  activateManager(request),
  activateManager(request),
]);
assert.equal(first.state, "ready");
assert.deepEqual(second, first);
assert.deepEqual(await activateManager(request), first);
assert.equal(existsSync(store), true);
assert.deepEqual(await activeManager(data), { state: "blocked" });

const owner = ownerAddress();
const endpoint = new URL(first.address);
assert.equal(endpoint.origin, owner);
assert.match(endpoint.pathname, /^\/studio\/[a-f0-9]{64}\/$/);
assert.equal((await fetch(first.address)).status, 200);
const list = (url) =>
  fetch(url + "manage", {
    method: "POST",
    headers: { origin: owner, "content-type": "application/json" },
    body: JSON.stringify({ action: "list" }),
  });
const dashboard = await (await list(first.address)).json();
assert.equal(dashboard.address, "http://localhost:" + process.env.TV_PORT);
assert.equal(dashboard.screens.length, 0);
assert.equal((await fetch(dashboard.address)).status, 200);
const stale = owner + "/studio/" + "0".repeat(64) + "/";
assert.equal((await fetch(stale)).status, 409);
assert.equal((await list(stale)).status, 404);
console.log("Studio opened the installed library on loopback.");
