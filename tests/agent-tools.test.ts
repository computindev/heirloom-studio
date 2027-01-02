import { Array as Arr } from "effect";
import { test, expect, vi, onTestFinished } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { assemble, compile, hash } from "../src/server/editorial/bounds";
import type { Project } from "../src/schemas/commands";
import { ownerDestination, readOwnerReview } from "../src/agent/owner-review";
import { clean } from "../src/arrange";
import { keepShot } from "../src/kept-moment";
import { DatabaseSync } from "node:sqlite";
import { numberedAlbum } from "./numbered-album";
import { captionProject } from "./caption-project";

const entry = ["--import", "tsx", "scripts/agent.ts"];
async function workspace() {
  const dir = mkdtempSync(join(tmpdir(), "hs-agent-"));
  const env = {
    IMPORT_ROOT: join(dir, "inputs"),
    WORKSPACE_ROOT: join(dir, "work"),
    HS_TEST_ENV: "1",
    DOTENV_CONFIG_PATH: join(dir, "empty.env"),
    HOME: dir,
    PATH: process.env.PATH ?? "",
  };
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  vi.resetModules();
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(env.IMPORT_ROOT, "Álbum privado"), { recursive: true });
  const db = await import("../src/server/jobs/db");
  const create = {
    action: "create",
    commandId: "start",
    name: "Nombre privado",
    folderId: db.sources().folders[0].id,
    musicId: "walzer-play",
    targetFrames: 90,
  };
  const { projectId } = db.command(create);
  const p = db.claim(projectId)!;
  p.catalog = {
    version: 1,
    fps: 30,
    projectId,
    targetFrames: 90,
    clips: [clip("alpha"), clip("beta")],
  };
  p.finish = {
    color: "sun",
    dissolve: false,
    title: "Título privado",
    lowerTitle: true,
    credit: "/directorio/absoluto",
    duckDb: 7,
  };
  p.edl = compile(assemble(p.catalog), p.catalog, 1);
  p.run.error = "/directorio/absoluto api_key=privada";
  p.excluded = ["tema privado"];
  p.evidence = {
    alpha: {
      sampling: "prueba",
      provider: "local",
      levels: "bytes-privados",
      sampleFrames: [8],
      audioOffsetSamples: 0,
    },
  };
  function publish() {
    const frames = p.edl!.durationFrames;
    const id = hash(projectId) + ".mp4";
    const receipt = captionProject().output!.receipt!;
    p.grid = {
      musicHash: "track",
      method: "none",
      beats: [],
      onsets: [],
      confidence: null,
    };
    p.output = {
      id,
      frames,
      revision: p.revision,
      receipt: {
        ...receipt,
        mixId: hash([p.grid.musicHash, p.edl!.acts]),
        final: { ...receipt.final, frames },
      },
    };
    mkdirSync(db.artifact(p, ""), { recursive: true });
    writeFileSync(db.artifact(p, id), "contenido privado");
    db.update(p, "succeeded");
  }
  return { db, p, env, create, projectId, publish };
}
function clip(clipId: string) {
  return {
    clipId,
    frames: 90,
    sourceHash: "huella",
    hasAudio: true,
    keyframeIds: ["a", "b", "c"],
    proxyId: "proxy",
    description: "Descripción privada",
    moments: [{ kind: "abrazo" as const, inFrame: 8, outFrame: 9 }],
    transcript: [{ inFrame: 1, outFrame: 14, text: "Diálogo privado" }],
    emotionScore: null,
    visualQuality: null,
    voice: null,
    laughter: null,
  };
}
async function connect(env: Record<string, string>, ...flags: string[]) {
  const client = new Client({ name: "heirloom-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...entry, "mcp", ...flags],
    env,
  });
  onTestFinished(() => client.close());
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const reply = await client.callTool({
      name: "heirloom_" + name,
      arguments: args,
    });
    const value = reply.structuredContent as Record<string, unknown>;
    expect(reply.isError).toBe(!value.ok);
    expect(reply.content).toEqual([
      { type: "text", text: JSON.stringify(value) },
    ]);
    return value;
  };
  return {
    client,
    call,
    send: (command: unknown) => call("command", { command }),
  };
}
function cli(env: Record<string, string>, args: string[], input: unknown = {}) {
  const result = spawnSync(process.execPath, [...entry, ...args], {
    env,
    input: JSON.stringify(input),
    encoding: "utf8",
    timeout: 30000,
  });
  expect(result.stderr).toBe("");
  const value = JSON.parse(result.stdout);
  expect(result.status).toBe(value.ok ? 0 : 1);
  return value;
}
const rejected = (code: string) => ({ ok: false, error: { code } });
const privateData = /privad|directorio|huella|proxy|api_key/i;

test("review destinations only carry Studio identifiers, including older proposal hashes", () => {
  const p = captionProject();
  p.id = "12345678-abcd-4321-9876-123456789abc";
  p.proposal = p.edl;
  p.proposalId = "a".repeat(64);
  const proposal = ownerDestination(p, "pending_proposal");
  expect(proposal?.href).toBe(
    `/projects/${p.id}/director?review=proposal&revision=${p.revision}&proposal=${p.proposalId}`,
  );
  expect(ownerDestination(p, "saved_edit")).toBeUndefined();
  expect(
    readOwnerReview({
      review: "proposal",
      revision: p.revision,
      proposal: p.proposalId,
    }),
  ).toEqual({
    kind: "pending_proposal",
    revision: p.revision,
    proposalId: p.proposalId,
  });
  for (const id of [
    "../privado",
    "https://example.invalid",
    "token=privado",
    "frase privada",
  ]) {
    expect(ownerDestination({ ...p, id }, "pending_proposal")).toBeUndefined();
    expect(
      ownerDestination({ ...p, proposalId: id }, "pending_proposal"),
    ).toBeUndefined();
  }
  expect(readOwnerReview({ review: "proposal", revision: p.revision })).toBe(
    "invalid",
  );
  expect(
    readOwnerReview({
      review: "edit",
      revision: p.revision,
      proposal: p.proposalId,
    }),
  ).toBe("invalid");
  expect(readOwnerReview({ review: "edit", revision: -1 })).toBe("invalid");
  expect(readOwnerReview({})).toBeUndefined();
  p.run.status = "running";
  expect(ownerDestination(p, "pending_proposal")).toBeUndefined();
});

test("the agent can recover from a blocked recording without receiving its contents", async () => {
  const { db, p, projectId, env, publish } = await workspace();
  p.musicId = "recorded-score";
  p.musicFrames = 90;
  const withWords = (id: string, text: string) => ({
    ...clip(id),
    transcript: [{ inFrame: 3, outFrame: 40, text }],
  });
  p.catalog = {
    ...p.catalog!,
    clips: [
      withWords("alpha", "Diálogo privado"),
      withWords("beta", "No me grabes."),
    ],
  };
  const shot = (clipId: string, start: number, end: number, audio = false) => ({
    clipId,
    inFrame: start,
    outFrame: end,
    keepOriginalAudio: audio,
  });
  const draft = (first: string, length: number, audio: boolean) => ({
    acts: [
      [shot(first, 0, length, audio)],
      [shot(first === "alpha" ? "beta" : "alpha", 40, 65)],
      [shot("beta", 65, 85)],
    ],
  });
  p.edl = compile(draft("alpha", 45, false), p.catalog!, p.revision);
  publish();
  const { send } = await connect(env, "--propose-only");
  const order = (id: string, first: string, frames: number) => ({
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
    commandId: id,
    action: "propose",
    draft: draft(first, frames, true),
  });
  const before = db.get(projectId);
  const clipped = order("clipped", "alpha", 23);
  const denied = await send(clipped);
  expect(denied).toMatchObject({
    ok: false,
    error: { code: "rejected", message: expect.stringContaining("Montaje") },
    recovery: {
      effect: "unchanged",
      next: { kind: "review_in_studio", readProject: false, askHuman: true },
      ownerReview: {
        kind: "saved_edit",
        href: `/projects/${projectId}/director?review=edit&revision=${p.revision}`,
      },
      project: { revision: p.revision, proposalId: null },
    },
  });
  expect(denied).toEqual(cli(env, ["command", "--propose-only"], clipped));
  expect(denied).toEqual(await send(order("reserved", "beta", 45)));
  expect(JSON.stringify(denied)).not.toMatch(privateData);
  expect(JSON.stringify(denied)).not.toMatch(
    /alpha|beta|grabes|delicad|inFrame|outFrame|transcript/i,
  );
  const tooLong = order("too-long", "alpha", 46);
  const excess = await send(tooLong);
  expect(excess).not.toHaveProperty("recovery.ownerReview");
  expect(excess).toEqual(cli(env, ["command", "--write"], tooLong));
  expect(excess).toMatchObject({
    error: { code: "rejected", message: expect.stringContaining("pista") },
    recovery: {
      effect: "unchanged",
      next: { kind: "revise_request", askHuman: false },
    },
  });
  expect(db.get(projectId)).toEqual(before);
  expect(await send(order("complete", "alpha", 45))).toMatchObject({
    ok: true,
  });
  expect(db.get(projectId)).toMatchObject({
    revision: before.revision,
    edl: before.edl,
    proposalId: expect.any(String),
  });
});

test("MCP de solo lectura descubre el esquema, pagina y notifica cambios de otro cliente", async () => {
  const { db, p, env, projectId } = await workspace();
  db.update(p, "succeeded");
  const { client, call, send } = await connect(env);
  expect(client.getInstructions()).toMatch(/Solo lectura/);
  const { tools } = await client.listTools();
  expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
  expect(tools.map((t) => t.name)).not.toContain("heirloom_command");
  const capabilities = await call("capabilities");
  expect(capabilities).toMatchObject({
    permissions: {
      write: false,
      allowExternal: false,
      labels: false,
      transcripts: false,
    },
  });
  expect(JSON.stringify(capabilities.commandSchema)).toContain(
    "expectedRevision",
  );
  expect(JSON.stringify(capabilities.commandSchema)).toContain(
    "expectedCatalogHash",
  );
  for (const name of ["search", "captions"]) {
    expect(tools.map((t) => t.name)).not.toContain("heirloom_" + name);
    expect(capabilities.methods).not.toContain(name);
    expect(await call(name, { projectId, transcripts: true })).toMatchObject(
      rejected("transcripts_disabled"),
    );
  }
  expect(
    await send({
      action: "render",
      commandId: "bad",
      projectId,
      expectedRevision: 1,
    }),
  ).toMatchObject(rejected("read_only"));
  expect(await call("sources", { labels: true })).toMatchObject(
    rejected("invalid_input"),
  );
  expect(await call("catalog", { projectId, transcripts: true })).toMatchObject(
    rejected("invalid_input"),
  );
  const state = await call("project", { projectId });
  expect(
    await call("wait", { projectId, after: state.stateToken, timeoutMs: 0 }),
  ).toMatchObject({ ok: true, changed: false });
  expect(state).toMatchObject({
    revision: 1,
    finish: { duckDb: 7 },
    runId: p.run.id,
    status: "succeeded",
  });
  expect(state.finish).not.toHaveProperty("lowerTitle");
  const first = await call("catalog", { projectId, limit: 1 });
  expect(first).toMatchObject({
    total: 2,
    nextOffset: 1,
    clips: [{ clipId: "alpha", alias: "c1" }],
  });
  const second = await call("catalog", {
    projectId,
    offset: first.nextOffset,
    catalogHash: first.catalogHash,
  });
  expect(second).toMatchObject({
    nextOffset: null,
    clips: [{ clipId: "beta", alias: "c2" }],
  });
  expect(await call("catalog", { projectId, alias: "c2" })).toEqual(second);
  expect(await call("catalog", { projectId, clipId: "beta" })).toEqual(second);
  expect(
    await call("catalog", { projectId, catalogHash: "stale" }),
  ).toMatchObject(rejected("catalog_changed"));
  const { resources } = await client.listResources();
  const uri = resources[0].uri;
  expect(uri).toBe("heirloom://projects");
  const snapshot = await client.readResource({ uri });
  expect(
    JSON.stringify([state, first, snapshot, await call("sources")]),
  ).not.toMatch(privateData);
  const changes: string[] = [];
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, (n) => {
    changes.push(n.params.uri);
  });
  await client.subscribeResource({ uri });
  const waiting = call("wait", {
    projectId,
    after: state.stateToken,
    timeoutMs: 5000,
  });
  db.command({
    projectId,
    commandId: "scene",
    action: "scene",
    expectedRevision: 1,
    cutId: "0-0",
    instruction: "solo voz",
  });
  const proposalId = db.get(projectId).proposalId;
  expect(await waiting).toMatchObject({ changed: true, proposalId });
  await expect.poll(() => changes, { timeout: 6000 }).toEqual([uri]);
  expect(JSON.stringify(await client.readResource({ uri }))).toContain(
    proposalId!,
  );
  await client.unsubscribeResource({ uri });
});

test("MCP conserva recibos, protege revisiones y permite operaciones locales sin cuota", async () => {
  const { db, p, env, projectId, create } = await workspace();
  p.mode = "automatic";
  p.consent = true;
  db.update(p, "succeeded");
  const { client, call, send } = await connect(env, "--write", "--labels");
  const tool = (await client.listTools()).tools.find(
    (t) => t.name === "heirloom_command",
  )!;
  expect(tool.inputSchema.required).toEqual(["command"]);
  const read = await call("project", { projectId });
  expect(read.name).toBe("Nombre privado");
  expect(JSON.stringify(read)).not.toMatch(/directorio|api_key/);
  const catalog = await call("catalog", { projectId });
  expect(JSON.stringify(catalog)).toContain("Descripción privada");
  expect(JSON.stringify(catalog)).not.toMatch(/Diálogo privado|abrazo/);
  expect(
    await send({
      action: "scene",
      projectId,
      commandId: "hidden",
      expectedRevision: 1,
      cutId: "0-0",
      instruction: "busca un abrazo",
    }),
  ).toMatchObject(rejected("transcripts_disabled"));
  const base = { projectId, expectedRevision: 1 };
  const direct = { ...base, commandId: "direction", action: "direct" };
  expect(
    await call("command", { command: direct, allowExternal: true }),
  ).toMatchObject(rejected("invalid_input"));
  expect(await send({ ...direct, allowExternal: true })).toMatchObject(
    rejected("invalid_input"),
  );
  expect(await send(direct)).toMatchObject(rejected("external_disabled"));
  expect(
    await send({
      ...create,
      commandId: "cloud",
      mode: "automatic",
      consent: true,
    }),
  ).toMatchObject(rejected("external_disabled"));
  expect(db.get(projectId).run.id).toBe(p.run.id);
  expect(
    await send({
      ...base,
      commandId: "idea",
      action: "scene",
      cutId: "0-0",
      instruction: "solo voz",
    }),
  ).toMatchObject({ ok: true });
  const { proposalId } = await call("project", { projectId });
  const accept = { ...base, commandId: "accept", action: "accept", proposalId };
  expect(await send({ ...accept, proposalId: "old" })).toMatchObject(
    rejected("stale_proposal"),
  );
  const accepted = await send(accept);
  expect(accepted).toMatchObject({
    ok: true,
    receipt: { revision: 2, projectId },
  });
  expect(await send(accept)).toEqual(accepted);
  expect(
    await send({ ...base, commandId: "later", action: "render" }),
  ).toMatchObject(rejected("stale_revision"));
  const active = db.get(projectId);
  expect(
    await send({
      ...base,
      expectedRevision: 2,
      action: "cancel",
      commandId: "cancel",
      runId: active.run.id,
    }),
  ).toMatchObject({ ok: true });
  expect(db.get(projectId).run.status).toBe("cancelled");
  const local = await send({ ...create, commandId: "local" });
  expect(local.ok).toBe(true);
  expect(await send({ ...create, commandId: "local" })).toEqual(local);
  expect(db.projects()).toHaveLength(2);
});

test("MCP can request and exhaust protected local orders on a disconnected automatic project", async () => {
  const { db, p, env, projectId } = await workspace();
  p.mode = "automatic";
  p.consent = false;
  p.fromGooglePhotos = true;
  p.edl = { ...p.edl!, keptMoment: keepShot(p.edl!.acts[0][0], p.catalog!) };
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--write");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const base = { projectId, expectedRevision: p.revision };
  const direct = { ...base, action: "direct", commandId: "another" };
  expect(await send(direct)).toMatchObject({ ok: true });
  await processJob(db.claim(projectId)!);
  const first = await call("project", { projectId });
  expect(first.status).toBe("succeeded");
  expect(first.proposalId).toBeTruthy();
  expect(first.requests).toBe(0);
  expect(
    await send({
      ...base,
      action: "discard",
      commandId: "discard",
      proposalId: first.proposalId,
    }),
  ).toMatchObject({ ok: true });
  expect(await send({ ...direct, commandId: "again" })).toMatchObject({
    ok: true,
  });
  await processJob(db.claim(projectId)!);
  const next = await call("project", { projectId });
  expect(next.status).toBe("succeeded");
  expect(next.requests).toBe(0);
  expect(next.proposalId).toBeUndefined();
  expect(next.otherCutNotice).toMatch(/Ya viste/);
  expect(db.get(projectId).edl).toEqual(p.edl);
});

test("el agente reconoce la opción local del dueño sin poder imponerla", async () => {
  const { db, p, env, projectId } = await workspace();
  p.mode = "automatic";
  p.consent = true;
  p.edl = undefined;
  p.grid = {
    musicHash: "track",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  p.musicFrames = 90;
  db.update(p, "failed");
  const { send, call } = await connect(env, "--write", "--allow-external");
  const order = {
    action: "finishHere",
    commandId: "choose",
    expectedRevision: 1,
    runId: p.run.id,
    projectId,
  };
  expect(
    JSON.stringify((await call("capabilities")).commandSchema),
  ).not.toContain("finishHere");
  expect(await call("project", { projectId })).toMatchObject({
    canFinishHereInStudio: true,
    canAssembleLocally: true,
  });
  expect(await send(order)).toMatchObject(rejected("invalid_input"));
  expect(db.get(projectId).mode).toBe("automatic");
  db.command(order);
  expect(await call("project", { projectId })).toMatchObject({
    localOnly: true,
    canFinishHereInStudio: false,
    mode: "manual",
  });
});

test("el permiso externo no suple los consentimientos de Gemini ni de Google Fotos", async () => {
  const { db, p, env, create, projectId } = await workspace();
  p.mode = "automatic";
  p.consent = false;
  db.update(p, "succeeded");
  const { send, call } = await connect(
    env,
    "--write",
    "--allow-external",
    "--transcripts",
  );
  const body = JSON.stringify(await call("catalog", { projectId }));
  expect(body).toContain("Diálogo privado");
  expect(body).not.toContain("Descripción privada");
  const auto = { ...create, commandId: "auto", mode: "automatic" };
  expect(await send(auto)).toMatchObject(rejected("consent_required"));
  const direct = {
    projectId,
    commandId: "test",
    expectedRevision: 1,
    action: "direct",
  };
  expect(await send(direct)).toMatchObject(rejected("consent_required"));
  expect(await send({ ...direct, consent: true })).toMatchObject(
    rejected("invalid_input"),
  );
  writeFileSync(join(env.IMPORT_ROOT, "Álbum privado", db.pickerMarker), "");
  expect(await send({ ...auto, consent: true })).toMatchObject(
    rejected("limited_use_required"),
  );
  db.command({
    projectId,
    commandId: "render",
    expectedRevision: 1,
    action: "render",
  });
  const q: Project = db.claim(projectId)!;
  q.consent = true;
  q.limitedUse = false;
  q.fromGooglePhotos = true;
  q.edl = undefined;
  q.musicFrames = 90;
  db.update(q, "failed");
  rmSync(join(env.IMPORT_ROOT, "Álbum privado", db.pickerMarker));
  expect(await send(direct)).toMatchObject(rejected("limited_use_required"));
  expect(
    await send({ ...direct, action: "music", musicId: "walzer-tender" }),
  ).toMatchObject(rejected("limited_use_required"));
  expect(db.get(projectId).run.status).toBe("failed");
  const local = await connect(env, "--write");
  expect(
    await local.send({ ...direct, action: "localAssembly" }),
  ).toMatchObject({ ok: true });
  expect(db.get(projectId).run.operation).toBe("localAssembly");
});

test("CLI JSON consume stdin, no eleva permisos y aplica órdenes idempotentes", async () => {
  const { db, p, env, projectId } = await workspace();
  db.update(p, "succeeded");
  const status = cli(env, ["project"], { projectId });
  expect(status).toMatchObject({ ok: true, status: "succeeded", revision: 1 });
  expect(JSON.stringify(status)).not.toMatch(privateData);
  const order = {
    projectId,
    commandId: "cli",
    expectedRevision: 1,
    action: "edit",
    cutId: "0-0",
    change: { op: "audio", keep: true },
  };
  expect(cli(env, ["command"], order)).toMatchObject(rejected("read_only"));
  expect(cli(env, ["command", "--allow-external"], order)).toMatchObject(
    rejected("invalid_permissions"),
  );
  const applied = cli(env, ["command", "--write"], order);
  expect(applied).toMatchObject({
    ok: true,
    receipt: { projectId, revision: 2 },
  });
  expect(cli(env, ["command", "--write", JSON.stringify(order)])).toEqual(
    applied,
  );
  expect(
    cli(env, ["wait"], { projectId, after: status.stateToken, timeoutMs: 0 }),
  ).toMatchObject({ changed: true, revision: 2, status: "queued" });
  expect(db.get(projectId).edl?.acts[0][0].keepOriginalAudio).toBe(true);
});

test("CLI y MCP ofrecen el cuaderno en solo lectura sin exponer datos", async () => {
  const { db, p, env, projectId } = await workspace();
  db.update(p, "succeeded");
  const before = db.get(projectId);
  const target = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
  };
  const expected = {
    ok: true,
    recovery: {
      effect: "unchanged",
      next: { kind: "open_place_history", askHuman: true, readProject: false },
    },
    nextStep: {
      kind: "open_place_history",
      href: "/projects/" + projectId + "/catalog#lugares",
      requiresConfirmation: true,
      readOnly: true,
    },
  };
  expect(
    cli(env, ["director"], {
      ...target,
      message: "Show how this place has changed over the years.",
    }),
  ).toEqual(expected);
  const { call } = await connect(env);
  expect(
    await call("director", {
      ...target,
      message: "Muéstrame cómo ha cambiado este lugar con los años.",
    }),
  ).toEqual(expected);
  expect(db.get(projectId)).toEqual(before);
});

test("la búsqueda maneja un catálogo vacío recuperado sin exponer datos", async () => {
  const { p, projectId, db } = await workspace();
  // Existing snapshots are loaded from SQLite before full catalog validation.
  Object.assign(p.catalog!, { clips: [] });
  p.edl = undefined;
  expect(db.update(p, "succeeded")).toBe(true);
  const { invoke } = await import("../src/server/agent/headless");
  expect(
    await invoke(
      "search",
      { projectId, text: "familia" },
      {
        write: false,
        transcripts: true,
        labels: false,
        allowExternal: false,
      },
    ),
  ).toMatchObject({
    ok: true,
    hits: [],
    matchedClips: 0,
    total: 0,
    nextOffset: null,
  });
});

test("la búsqueda filtra por permisos y los subtítulos siguen la película publicada", async () => {
  const { p, env, projectId, publish, db } = await workspace();
  const draft = assemble(p.catalog!);
  draft.acts[0][0].keepOriginalAudio = true;
  p.edl = compile(draft, p.catalog!, 1);
  publish();
  const { call, client } = await connect(env, "--transcripts");
  expect((await client.listTools()).tools.map((t) => t.name)).toEqual(
    expect.arrayContaining(["heirloom_search", "heirloom_captions"]),
  );
  const found = await call("search", { projectId, text: "dialogo", limit: 1 });
  expect(found).toMatchObject({
    ok: true,
    matchedClips: 2,
    total: 2,
    nextOffset: 1,
    hits: [
      {
        clipId: "alpha",
        kind: "transcript",
        inFrame: 1,
        outFrame: 14,
        text: "Diálogo privado",
      },
    ],
  });
  expect(
    await call("search", {
      projectId,
      moment: "voice",
      offset: 1,
      catalogHash: found.catalogHash,
    }),
  ).toMatchObject({ hits: [{ clipId: "beta" }] });
  expect(
    await call("search", { projectId, text: "descripcion" }),
  ).toMatchObject({ hits: [], matchedClips: 0 });
  expect(await call("search", { projectId, moment: "abrazo" })).toMatchObject(
    rejected("labels_disabled"),
  );
  expect(
    await call("search", { projectId, catalogHash: "stale" }),
  ).toMatchObject(rejected("catalog_changed"));
  expect(await call("search", { projectId, labels: true })).toMatchObject(
    rejected("invalid_input"),
  );
  expect(await call("captions", { projectId })).toMatchObject({
    ok: true,
    total: 1,
    cues: [{ cutId: "0-0", inFrame: 1, outFrame: 14, text: "Diálogo privado" }],
  });
  const srt = await call("captions", {
    projectId,
    text: "dialogo",
    format: "srt",
    expectedRevision: 1,
  });
  expect(srt.content).toContain("00:00:00,033 --> 00:00:00,467");
  expect(srt.content).toContain("Diálogo privado");
  expect(
    cli(env, ["captions", "--transcripts"], { projectId, format: "vtt" })
      .content,
  ).toContain("WEBVTT");
  const full = await connect(env, "--labels", "--transcripts");
  expect(
    await full.call("search", { projectId, moment: "gestures", limit: 1 }),
  ).toMatchObject({
    hits: [
      { kind: "abrazo", inFrame: 8, outFrame: 9, text: "Descripción privada" },
    ],
  });
  db.command({
    action: "edit",
    projectId,
    expectedRevision: 1,
    cutId: "0-0",
    change: { op: "audio", keep: false },
    commandId: "mute",
  });
  expect(await call("captions", { projectId })).toMatchObject({
    total: 0,
    cues: [],
  });
  expect(
    await call("captions", { projectId, expectedRevision: 1 }),
  ).toMatchObject(rejected("stale_revision"));
});

test("el director local prepara sin escribir, preserva títulos privados y exige catálogo vigente", async () => {
  const { p, env, projectId, db } = await workspace();
  p.mode = "automatic";
  db.update(p, "succeeded");
  const { call, send } = await connect(env);
  const base = {
    projectId,
    expectedRevision: 1,
    expectedCatalogHash: p.edl!.catalogHash,
  };
  const request = { ...base, message: "Acorta la toma 1 en 3 fotogramas" };
  const before = db.get(projectId);
  expect(
    await call("director", { ...request, provider: "gemini" }),
  ).toMatchObject(rejected("invalid_input"));
  expect(
    await call("director", { ...request, expectedCatalogHash: "old" }),
  ).toMatchObject(rejected("catalog_changed"));
  expect(
    await call("director", { ...request, expectedRevision: 0 }),
  ).toMatchObject(rejected("stale_revision"));
  expect(
    await call("director", { ...request, message: "Blanco y negro" }),
  ).toMatchObject(rejected("labels_disabled"));
  expect(
    await call("director", {
      ...request,
      message: "Busca una sonrisa en la toma 1",
    }),
  ).toMatchObject(rejected("transcripts_disabled"));
  for (const message of [
    "Remove the repetitive shots.",
    "Make a shorter version without losing the important moments.",
  ])
    expect(await call("director", { ...request, message })).toMatchObject(
      rejected("transcripts_disabled"),
    );
  const preview = await call("director", request);
  expect(preview).toMatchObject({
    ok: true,
    operations: ["shorten"],
    command: { action: "propose", ...base },
  });
  expect(preview.command).not.toHaveProperty("finish");
  expect(JSON.stringify(preview)).not.toMatch(privateData);
  expect(await send(preview.command)).toMatchObject(rejected("read_only"));
  const editor = await connect(env, "--write", "--labels");
  expect(await editor.call("project", { projectId })).toMatchObject({
    finish: { lowerTitle: true },
  });
  expect(
    await editor.call("director", { ...request, message: "Blanco y negro" }),
  ).toMatchObject(rejected("hidden_text"));
  const styled = await editor.call("director", {
    ...request,
    message: "Crédito: Dirección; blanco y negro",
  });
  expect(styled).toMatchObject({
    command: {
      action: "propose",
      finish: { color: "silver", title: "Título privado", credit: "Dirección" },
    },
  });
  const order = preview.command as Record<string, unknown>;
  expect(
    await editor.send({ ...order, expectedCatalogHash: "stale" }),
  ).toMatchObject(rejected("catalog_changed"));
  expect(db.get(projectId)).toEqual(before);
  const submitted = await editor.send(order);
  expect(submitted).toMatchObject({
    ok: true,
    receipt: { revision: 1, runId: p.run.id },
  });
  expect(await editor.send(order)).toEqual(submitted);
  expect(await editor.send({ ...order, commandId: "duplicate" })).toMatchObject(
    rejected("pending_proposal"),
  );
  const proposed = await call("project", { projectId });
  expect(proposed).toMatchObject({
    proposalSource: "agent",
    durationFrames: 90,
    proposal: { durationFrames: 87, finish: { duckDb: 7 } },
  });
  expect(JSON.stringify(proposed)).not.toMatch(privateData);
  expect(db.get(projectId).proposalFinish).toEqual(p.finish);
  expect(db.get(projectId).edl).toEqual(before.edl);
  const confirm = { projectId, expectedRevision: 1 };
  expect(
    await editor.send({
      ...confirm,
      commandId: "discard",
      action: "discard",
      proposalId: proposed.proposalId,
    }),
  ).toMatchObject({ ok: true });
  expect(await editor.send(styled.command)).toMatchObject({ ok: true });
  const next = await call("project", { projectId });
  expect(next).toMatchObject({ proposal: { finish: { color: "silver" } } });
  expect(JSON.stringify(next)).not.toMatch(/privado|dirección/i);
  expect(
    await editor.send({
      ...confirm,
      commandId: "accept",
      action: "accept",
      proposalId: next.proposalId,
    }),
  ).toMatchObject({ ok: true });
  expect(db.get(projectId).finish).toMatchObject({
    color: "silver",
    credit: "Dirección",
  });
});

test("discarding an agent proposal advances the next local choice across chat and MCP", async () => {
  const { db, p, projectId, env } = await workspace();
  p.catalog = {
    ...p.catalog!,
    clips: [clip("alpha"), clip("beta"), clip("gamma")],
  };
  p.edl = compile(
    {
      acts: p.catalog.clips.map(({ clipId }) => [
        { clipId, inFrame: 0, outFrame: 60, keepOriginalAudio: false },
      ]),
    },
    p.catalog,
    p.revision,
  );
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--write");
  const message = "Give me a completely different interpretation.";
  const base = { projectId, expectedRevision: p.revision };
  const request = { ...base, expectedCatalogHash: p.edl.catalogHash, message };
  const propose = async (id: string) => {
    const r = await call("director", request);
    expect(r.ok).toBe(true);
    const cmd = r.command as Record<string, unknown>;
    expect(await send({ ...cmd, commandId: id })).toMatchObject({ ok: true });
    return db.get(projectId);
  };
  const first = await propose("first");
  const saved = first.proposal!;
  expect(
    await send({
      ...base,
      action: "discard",
      commandId: "discard",
      proposalId: first.proposalId,
    }),
  ).toMatchObject({ ok: true });
  const { applyPlan } = await import("../src/server/agent/apply");
  const { localPlan } = await import("../src/server/agent/local");
  const chat = applyPlan(db.get(projectId), localPlan(message, 1, 3));
  const second = await propose("second");
  const order = (draft: { acts: readonly (readonly { clipId: string }[])[] }) =>
    draft.acts.flat().map((c) => c.clipId);
  expect(order(chat.candidate!)).not.toEqual(order(saved));
  expect(order(second.proposal!)).toEqual(order(chat.candidate!));
  expect(second.edl).toEqual(p.edl);
  expect(
    await send({
      ...base,
      action: "accept",
      commandId: "accept",
      proposalId: second.proposalId,
    }),
  ).toMatchObject({ ok: true });
  expect(db.get(projectId).otherCuts).toMatchObject({ revision: 2 });
  expect(db.get(projectId).otherCuts?.seen).toHaveLength(3);
});

test("director MCP alternates without semantic permissions, and checks voice access before illustrating", async () => {
  const { p, env, projectId, db } = await workspace();
  p.catalog = {
    ...p.catalog!,
    clips: [
      {
        ...clip("alpha"),
        transcript: null,
        voice: [{ inFrame: 27, outFrame: 34 }],
        moments: [],
      },
      clip("beta"),
      clip("gamma"),
      { ...clip("picture"), hasAudio: false, photo: true, voice: null },
    ],
  };
  p.edl = compile(
    {
      acts: ["alpha", "beta", "gamma"].map((clipId) => [
        { clipId, inFrame: 0, outFrame: 60, keepOriginalAudio: true },
      ]),
    },
    p.catalog,
    p.revision,
  );
  db.update(p, "succeeded");
  const before = db.get(projectId);
  const base = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
  };
  const { call } = await connect(env);
  expect(
    await call("director", {
      ...base,
      message: "Give me a completely different interpretation.",
    }),
  ).toMatchObject({
    ok: true,
    operations: ["alternate"],
    command: { action: "propose", ...base },
  });
  const voice = {
    ...base,
    message: "Keep the original voice while showing the photographs.",
  };
  expect(await call("director", voice)).toMatchObject(
    rejected("transcripts_disabled"),
  );
  const listener = await connect(env, "--transcripts");
  const proposed = await listener.call("director", voice);
  expect(proposed).toMatchObject({
    ok: true,
    operations: ["cutaway"],
    command: {
      action: "propose",
      ...base,
      draft: {
        acts: [
          [
            {
              clipId: "alpha",
              cutawayPhotoId: "picture",
              keepOriginalAudio: true,
            },
          ],
          [{ clipId: "beta", keepOriginalAudio: true }],
          [{ clipId: "gamma", keepOriginalAudio: true }],
        ],
      },
    },
  });
  expect(JSON.stringify(proposed)).not.toMatch(privateData);
  expect(db.get(projectId)).toEqual(before);
});

test("recuperar una versión sin acabado elimina el título solo al aceptar", async () => {
  const { p, env, projectId, publish, db } = await workspace();
  p.finish = undefined;
  publish();
  db.command({
    action: "edit",
    projectId,
    expectedRevision: 1,
    cutId: "0-0",
    change: { op: "shorten", frames: 3 },
    commandId: "trim",
  });
  const active = db.claim(projectId)!;
  active.finish = {
    color: "sun",
    dissolve: true,
    title: "Título privado",
    credit: "",
  };
  db.update(active, "succeeded");
  const { call, send } = await connect(env, "--write");
  const base = { projectId, expectedRevision: 2 };
  const current = await call("project", { projectId });
  expect(current).toMatchObject({
    versions: [{ revision: 1, frames: 90 }],
    durationFrames: 87,
  });
  expect(JSON.stringify(current)).not.toMatch(/privado|hasTitles/);
  const restore = {
    action: "restoreVersion",
    ...base,
    commandId: "restore",
    revision: 1,
  };
  expect(await send({ ...restore, revision: 2 })).toMatchObject(
    rejected("incompatible_version"),
  );
  expect(await send(restore)).toMatchObject({ ok: true });
  const proposed = await call("project", { projectId });
  expect(proposed).toMatchObject({
    proposalFromRevision: 1,
    proposalSource: "history",
    finish: { color: "sun" },
    proposal: {
      durationFrames: 90,
      finish: { color: "natural", dissolve: false },
    },
  });
  expect(db.get(projectId).finish?.title).toBe("Título privado");
  expect(
    await send({
      action: "accept",
      ...base,
      proposalId: proposed.proposalId,
      commandId: "accept",
    }),
  ).toMatchObject({ ok: true, receipt: { revision: 3 } });
  expect(db.get(projectId).finish).toBeUndefined();
});

test("reintentar firstDirection solo es local si ya se guardó el montaje", async () => {
  const { p, db, env, projectId } = await workspace();
  p.mode = "automatic";
  p.consent = true;
  p.run.operation = "firstDirection";
  db.update(p, "failed");
  const { send } = await connect(env, "--write");
  const retry = {
    projectId,
    action: "retry",
    expectedRevision: 1,
    runId: p.run.id,
    commandId: "retry",
  };
  expect(await send(retry)).toMatchObject({ ok: true });
  const q = db.claim(projectId)!;
  expect(q.run.operation).toBe("firstDirection");
  q.edl = undefined;
  db.update(q, "failed");
  expect(
    await send({ ...retry, runId: q.run.id, commandId: "retry2" }),
  ).toMatchObject(rejected("external_disabled"));
});

test("el permiso de propuesta permite una entrega sin derechos de aceptación, descarte, render ni sustitución", async () => {
  const { p, env, projectId, db } = await workspace();
  db.update(p, "succeeded");
  const { client, call, send } = await connect(env, "--propose-only");
  const caps = await call("capabilities");
  expect(client.getInstructions()).toMatch(/Solo propuestas/);
  expect(caps.permissions).toMatchObject({
    write: false,
    proposeOnly: true,
    allowExternal: false,
  });
  const tool = (await client.listTools()).tools.find(
    (t) => t.name === "heirloom_command",
  )!;
  for (const schema of [caps.commandSchema, tool.inputSchema]) {
    expect(JSON.stringify(schema)).toContain('"restoreVersion"');
    expect(JSON.stringify(schema)).toContain('"propose"');
    expect(JSON.stringify(schema)).not.toMatch(
      /"(accept|render|discard|cancel|direct|scene|save)"/,
    );
  }
  const base = { projectId, expectedRevision: p.revision };
  const preview = await call("director", {
    ...base,
    expectedCatalogHash: p.edl!.catalogHash,
    message: "Acorta la toma 1 en 3 fotogramas",
  });
  expect(preview.ok).toBe(true);
  const first = await send(preview.command);
  expect(first.ok).toBe(true);
  expect(await send(preview.command)).toEqual(first);
  const pending = db.get(projectId);
  expect(pending.proposalSource).toBe("agent");
  expect(pending.run).toEqual(p.run);
  expect(pending.edl).toEqual(p.edl);
  const order = {
    ...base,
    commandId: "denied",
    proposalId: pending.proposalId,
  };
  for (const action of ["accept", "discard"]) {
    expect(await send({ ...order, action })).toMatchObject(
      rejected("proposal_only"),
    );
  }
  expect(
    await send({ ...base, commandId: "render", action: "render" }),
  ).toMatchObject(rejected("proposal_only"));
  expect(
    await send({
      ...base,
      commandId: "restore",
      action: "restoreVersion",
      revision: 1,
    }),
  ).toMatchObject(rejected("pending_proposal"));
  expect(db.get(projectId)).toEqual(pending);
  expect(cli(env, ["capabilities", "--propose-only", "--write"])).toMatchObject(
    rejected("invalid_permissions"),
  );
  expect(
    cli(env, ["capabilities", "--propose-only", "--allow-external"]),
  ).toMatchObject(rejected("invalid_permissions"));
}, 30000);

test("MCP prepares both locally verified pacing operations with scoped access and no transcript disclosure", async () => {
  const { p, env, projectId, db } = await workspace();
  const photo = (id: string) => ({
    ...clip(id),
    sourceHash: hash("same photo"),
    frames: 120,
    photo: true,
    hasAudio: false,
    transcript: null,
    moments: [],
  });
  p.catalog = {
    ...p.catalog!,
    clips: [clip("alpha"), photo("one"), photo("two"), clip("beta")],
  };
  const piece = (clipId: string, inFrame: number, outFrame: number) => ({
    clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: false,
  });
  const acts = [
    [piece("alpha", 0, 30)],
    [piece("one", 0, 120), piece("two", 0, 120), piece("beta", 0, 30)],
    [piece("alpha", 45, 75)],
  ];
  p.edl = compile({ acts }, p.catalog, p.revision);
  db.update(p, "succeeded");
  const base = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
  };
  const listener = await connect(env, "--transcripts");
  const full = await connect(env, "--labels", "--transcripts");
  for (const [message, op] of [
    ["Remove the repetitive shots.", "deduplicate"],
    [
      "Make a shorter version without losing the important moments.",
      "shorterFilm",
    ],
  ]) {
    expect(await listener.call("director", { ...base, message })).toMatchObject(
      rejected("labels_disabled"),
    );
    const result = await full.call("director", { ...base, message });
    expect(result).toMatchObject({
      ok: true,
      operations: [op],
      command: { action: "propose", ...base },
    });
    expect(result).toHaveProperty(
      "command.draft.acts.1",
      op === "deduplicate"
        ? [acts[1][0], acts[1][2]]
        : [acts[1][0], { ...acts[1][1], outFrame: 105 }, acts[1][2]],
    );
    expect(JSON.stringify(result)).not.toMatch(privateData);
  }
  expect(db.get(projectId).edl).toEqual(p.edl);
});

test("CLI and MCP explain an ambiguous local request and retain the verified export", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  publish();
  const before = db.get(projectId);
  const { call } = await connect(env);
  const request = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
    message: "Hazlo como aquella vez",
  };
  const clarification = await call("director", request);
  expect(clarification).toEqual(cli(env, ["director"], request));
  expect(clarification).toMatchObject({
    ...rejected("no_change"),
    recovery: {
      effect: "unchanged",
      next: { kind: "clarify_request", readProject: false, askHuman: true },
      project: {
        projectId,
        revision: p.revision,
        proposalId: null,
        output: {
          revision: p.revision,
          current: true,
          verified: true,
          filePresent: true,
        },
      },
    },
  });
  expect(JSON.stringify(clarification)).not.toMatch(privateData);
  expect(db.get(projectId)).toEqual(before);
  expect(await call("capabilities")).toMatchObject({ recoveryVersion: 1 });

  const followUp = { ...request, message: "Acorta la toma 1 en 3 fotogramas" };
  const draft = await call("director", followUp);
  expect(draft).toMatchObject({
    ok: true,
    recovery: { next: { kind: "review_draft", askHuman: true } },
    command: { action: "propose", expectedRevision: p.revision },
  });
  expect(db.get(projectId)).toEqual(before);

  rmSync(db.artifact(p, p.output!.id));
  expect(await call("director", request)).toMatchObject({
    recovery: { project: { output: { filePresent: false, verified: true } } },
  });
}, 30000);

test("Director distinguishes clarification, impossible changes and drafts with unconfirmed requests", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  publish();
  const before = db.get(projectId);
  const { call } = await connect(env, "--transcripts");
  const base = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
  };
  const direct = (message: string) => call("director", { ...base, message });
  const ambiguousOrder =
    "Give me a completely different interpretation; Acorta la toma 1 en 3 fotogramas";
  expect(await direct(ambiguousOrder)).toMatchObject({
    ...rejected("rejected"),
    recovery: { next: { kind: "clarify_request", askHuman: true } },
  });
  const impossible = "Acorta la toma 1 en 90 fotogramas";
  expect(await direct(impossible)).toMatchObject({
    ...rejected("rejected"),
    recovery: { next: { kind: "revise_request", askHuman: false } },
  });
  const photo = "Keep the original voice while showing the photographs";
  expect(await direct(photo)).toMatchObject({
    ...rejected("no_change"),
    recovery: { next: { kind: "revise_request", askHuman: false } },
  });
  const partial = await direct("Acorta la toma 1 en 3 fotogramas; " + photo);
  expect(partial).toMatchObject({
    ok: true,
    command: { action: "propose" },
    hasUnconfirmedRequests: true,
    recovery: {
      effect: "unchanged",
      next: {
        kind: "review_partial_draft",
        readProject: false,
        askHuman: true,
      },
    },
  });
  expect(JSON.stringify(partial)).not.toMatch(privateData);
  expect(db.get(projectId)).toEqual(before);
}, 30000);

test("an invalid request gets an actionable next step on both agent transports", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  publish();
  const before = db.get(projectId);
  const { call, send } = await connect(env, "--write");
  const base = { projectId, expectedRevision: p.revision };
  const scene = {
    ...base,
    action: "scene",
    commandId: "vague",
    instruction: "Hazlo como aquella vez",
    cutId: "0-0",
  };
  const result = await send(scene);
  expect(result).toEqual(cli(env, ["command", "--write"], scene));
  expect(result).toMatchObject({
    ...rejected("rejected"),
    recovery: {
      effect: "unchanged",
      next: { kind: "clarify_request", askHuman: true },
    },
  });
  for (const [message, expected] of [
    ["Baja el sonido original de la toma 1 en 4 dB", "0, 6 o 9 dB"],
    ["Pon la foto c99 en la toma 1", "esa foto"],
    ["Acorta la toma 1201 en 3 fotogramas", "1200"],
    ["Acorta la toma 1 en 18001 fotogramas", "18000"],
  ]) {
    const query = { ...base, expectedCatalogHash: p.edl!.catalogHash, message };
    const reply = await call("director", query);
    if (message.includes("4 dB"))
      expect(reply).toEqual(cli(env, ["director"], query));
    expect(reply).toMatchObject({
      ...rejected("rejected"),
      error: { message: expect.stringContaining(expected) },
      recovery: {
        effect: "unchanged",
        next: { kind: "revise_request", askHuman: false },
      },
    });
    expect(JSON.stringify(reply)).not.toMatch(privateData);
  }
  expect(db.get(projectId)).toEqual(before);
}, 30000);

test("a concurrent proposal remains available and stale orders require a fresh read", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  publish();
  const reviewer = await connect(env, "--write");
  const proposer = await connect(env, "--propose-only");
  const request = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
    message: "Acorta la toma 1 en 3 fotogramas",
  };
  const { command: draft } = await proposer.call("director", request);
  const oldCatalog = {
    ...(draft as Record<string, unknown>),
    expectedCatalogHash: "old-catalog",
  };
  const catalogConflict = await proposer.send(oldCatalog);
  expect(catalogConflict).toEqual(await reviewer.send(oldCatalog));
  expect(catalogConflict).toMatchObject({
    ...rejected("catalog_changed"),
    recovery: {
      effect: "unchanged",
      next: { kind: "read_project", readProject: true },
      project: { revision: p.revision, proposalId: null },
    },
  });
  const different = {
    ...(draft as Record<string, unknown>),
    commandId: "another-proposal",
  };
  expect(await proposer.send(draft)).toMatchObject({ ok: true });
  const before = db.get(projectId);
  const conflict = await proposer.send(different);
  expect(conflict).toEqual(await reviewer.send(different));
  expect(conflict).toEqual(cli(env, ["command", "--propose-only"], different));
  expect(conflict).toMatchObject({
    ...rejected("pending_proposal"),
    recovery: {
      effect: "unchanged",
      next: { kind: "review_proposal", readProject: true, askHuman: true },
      ownerReview: {
        kind: "pending_proposal",
        href: `/projects/${projectId}/director?review=proposal&revision=${p.revision}&proposal=${before.proposalId}`,
      },
      project: {
        revision: p.revision,
        proposalId: before.proposalId,
        output: { current: true, verified: true, filePresent: true },
      },
    },
  });
  const project = await proposer.call("project", { projectId });
  expect(project).toHaveProperty(
    "proposal.ownerReview",
    (conflict.recovery as { ownerReview: unknown }).ownerReview,
  );
  expect(await proposer.call("director", request)).toMatchObject({
    recovery: (conflict as { recovery: unknown }).recovery,
  });
  const base = { projectId, expectedRevision: p.revision };
  const scene = {
    ...base,
    commandId: "replace",
    action: "scene",
    instruction: "sin música",
    cutId: "0-0",
  };
  expect(await reviewer.send(scene)).toEqual(conflict);
  expect(cli(env, ["command", "--write"], scene)).toEqual(conflict);
  for (const change of [
    { action: "edit", cutId: "0-0", change: { op: "shorten", frames: 2 } },
    { action: "music", musicId: "walzer-tender" },
    { action: "direct" },
    { action: "ingest" },
  ]) {
    expect(
      await reviewer.send({ ...base, commandId: change.action, ...change }),
    ).toMatchObject(rejected("pending_proposal"));
  }
  // The original ID is still valid for a lost response.
  expect(await reviewer.send(draft)).toMatchObject({ ok: true });
  expect(db.get(projectId)).toEqual(before);
  const review = {
    action: "accept",
    projectId,
    expectedRevision: p.revision,
    proposalId: before.proposalId,
    commandId: "review",
  };
  expect(await reviewer.send({ ...review, proposalId: "other" })).toMatchObject(
    {
      ...rejected("stale_proposal"),
      recovery: {
        effect: "unchanged",
        next: { kind: "read_project" },
        project: { proposalId: before.proposalId },
      },
    },
  );
  const stale = await reviewer.send({ ...review, proposalId: "replaced" });
  expect(stale).not.toHaveProperty("recovery.ownerReview");
  expect(db.get(projectId)).toEqual(before);
  expect(await reviewer.send(review)).toMatchObject({ ok: true });
  expect(await proposer.send(different)).toMatchObject({
    ...rejected("stale_revision"),
    recovery: {
      effect: "unchanged",
      next: { kind: "read_project", readProject: true, askHuman: false },
      project: {
        revision: p.revision + 1,
        proposalId: null,
        output: {
          revision: p.revision,
          current: false,
          verified: true,
          filePresent: true,
        },
      },
    },
  });
}, 30000);

test("MCP proposes and reports quiet return using the existing finish contract", async () => {
  const { p, env, projectId, db } = await workspace();
  p.finish = { ...p.finish!, title: "", credit: "" };
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--propose-only");
  const request = (message: string) =>
    call("director", {
      projectId,
      expectedRevision: p.revision,
      expectedCatalogHash: p.edl!.catalogHash,
      message,
    });
  const scoped = await request(
    "Let the piano come back gently after the laugh",
  );
  expect(scoped.ok).toBe(false);
  expect(JSON.stringify(scoped)).toContain("todas las pausas");
  const partial = await request(
    "Suaviza la vuelta de la música; blanco y negro",
  );
  expect(partial).toMatchObject({
    ok: true,
    hasUnconfirmedRequests: true,
    recovery: { next: { kind: "review_partial_draft" } },
  });
  const response = await request(
    "Suaviza la vuelta de la música; toma 1 sin música",
  );
  expect(response).toMatchObject({
    ok: true,
    operations: ["quietReturn", "scene"],
    command: { action: "propose", finish: { quietReturn: true } },
  });
  expect(await send(response.command)).toMatchObject({ ok: true });
  const state = await call("project", { projectId });
  expect(state).toHaveProperty("proposal.finish.quietReturn", true);
  expect(state).not.toHaveProperty("finish.quietReturn");
  expect(db.get(projectId).revision).toBe(p.revision);
});

test("MCP proposes the music bridge without changing the approved revision", async () => {
  const { p, env, projectId, db } = await workspace();
  const field = { ...clip("field"), transcript: null, voice: [], moments: [] };
  p.catalog = {
    ...p.catalog!,
    clips: [field, { ...field, clipId: "photo", photo: true, hasAudio: false }],
  };
  const shot = (clipId: string, from: number, to: number) => ({
    clipId,
    inFrame: from,
    outFrame: to,
    keepOriginalAudio: clipId === "field",
  });
  p.edl = compile(
    {
      acts: [
        [shot("field", 0, 30)],
        [shot("photo", 0, 30)],
        [shot("field", 60, 90)],
      ],
    },
    p.catalog,
    p.revision,
  );
  p.finish = { ...p.finish!, title: "", credit: "" };
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--propose-only");
  const proposal = await call("director", {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
    message: "Suaviza la música entre las tomas",
  });
  expect(proposal).toMatchObject({
    ok: true,
    operations: ["musicBridge"],
    command: { action: "propose", finish: { musicBridge: true } },
  });
  expect(await send(proposal.command)).toMatchObject({ ok: true });
  const state = await call("project", { projectId });
  expect(state).toHaveProperty("proposal.finish.musicBridge", true);
  expect(state).not.toHaveProperty("finish.musicBridge");
  expect(db.get(projectId).revision).toBe(p.revision);
});

test("MCP can propose and inspect the new photo ending on an existing quiet cut", async () => {
  const { p, env, projectId, db } = await workspace();
  const field = { ...clip("field"), transcript: null, voice: [], moments: [] };
  p.catalog = {
    ...p.catalog!,
    clips: [
      field,
      {
        ...field,
        clipId: "photo",
        sourceHash: "photo",
        photo: true,
        hasAudio: false,
      },
    ],
  };
  const still = {
    clipId: "photo",
    inFrame: 0,
    outFrame: 30,
    keepOriginalAudio: false,
  };
  p.edl = compile(
    {
      acts: [
        [still],
        [{ ...still, clipId: "field", keepOriginalAudio: true }],
        [{ ...still, inFrame: 30, outFrame: 60 }],
      ],
    },
    p.catalog,
    p.revision,
  );
  p.finish = {
    ...p.finish!,
    title: "",
    credit: "",
    duckDb: 18,
    quietEnding: true,
  };
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--propose-only");
  const proposal = await call("director", {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
    message: "Mantener la música baja al pasar a las fotos",
  });
  expect(proposal).toMatchObject({
    ok: true,
    operations: ["ending"],
    command: {
      action: "propose",
      finish: { quietEnding: true, photoEnding: true },
    },
  });
  expect(await send(proposal.command)).toMatchObject({ ok: true });
  const state = await call("project", { projectId });
  expect(state).toHaveProperty("proposal.finish.photoEnding", true);
  expect(state).not.toHaveProperty("finish.photoEnding");
  expect(db.get(projectId).revision).toBe(p.revision);
});

test("read-only project inspection exposes the same local listening coordinates without labels or transcripts", async () => {
  const { db, p, env, projectId } = await workspace();
  const shot = (clipId: string, inFrame: number, outFrame: number) => ({
    clipId,
    inFrame,
    outFrame,
    keepOriginalAudio: true,
  });
  const retained = shot("alpha", 0, 30),
    middle = shot("alpha", 30, 60),
    tail = shot("beta", 0, 30);
  p.edl = compile(
    { acts: [[retained], [middle], [tail]] },
    p.catalog!,
    p.revision,
  );
  p.proposal = compile(
    {
      acts: [
        [tail, retained],
        [{ ...middle, originalReduction: 9 }],
        [{ ...shot("beta", 30, 60), originalReduction: 6 }],
      ],
    },
    p.catalog!,
    p.revision + 1,
  );
  p.proposalId = "staged";
  db.update(p, "succeeded");
  const result = cli(env, ["project"], { projectId });
  expect(result.proposal.separateRecordingLevels).toEqual([
    {
      side: "proposal",
      shot: 4,
      frame: 90,
      clipId: "beta",
      sourceInFrame: 30,
      sourceOutFrame: 60,
      reduction: 6,
    },
  ]);
  expect(result.proposal.recordingLevelChanges).toEqual([
    {
      clipId: "alpha",
      sourceInFrame: 30,
      sourceOutFrame: 60,
      saved: { shot: 2, frame: 30, reduction: 0 },
      proposal: { shot: 3, frame: 60, reduction: 9 },
    },
  ]);
  expect(JSON.stringify(result)).not.toMatch(privateData);
});

test("el catálogo autorizado conserva ambas omisiones, incluso al buscar una frase", async () => {
  const { p, env, projectId, publish } = await workspace();
  Object.assign(p.catalog!.clips[0].transcript![0], {
    omissionBefore: true,
    omissionAfter: true,
  });
  const draft = assemble(p.catalog!);
  draft.acts[0][0].keepOriginalAudio = true;
  p.edl = compile(draft, p.catalog!, 1);
  publish();
  const { call } = await connect(env, "--transcripts");
  expect(await call("catalog", { projectId, alias: "c1" })).toMatchObject({
    clips: [
      {
        transcript: [
          {
            text: "Diálogo privado",
            omissionBefore: true,
            omissionAfter: true,
          },
        ],
      },
    ],
  });
  expect(
    await call("search", { projectId, text: "diálogo", limit: 1 }),
  ).toMatchObject({
    hits: [{ text: "… Diálogo privado …" }],
  });
  expect(await call("captions", { projectId })).toMatchObject({
    cues: [{ text: "… Diálogo privado …" }],
  });
});

test("el agente puede advertir sobre voces sin leer el nombre del archivo ni la transcripción", async () => {
  const { db, p, projectId } = await workspace();
  const { invoke } = await import("../src/server/agent/headless");
  const edl = p.edl!;
  p.stories = [
    {
      id: "inicio",
      kind: "sequence",
      title: "Inicio privado",
      detail: "Detalle privado",
      edl,
    },
    {
      id: "aire",
      kind: "ambience",
      title: "Título privado",
      detail: "Detalle privado",
      edl,
    },
  ];
  p.edl = undefined;
  db.update(p, "succeeded");
  const permissions = {
    write: false,
    transcripts: false,
    labels: false,
    allowExternal: false,
  };
  const item = {
    id: "aire",
    kind: "ambience",
    reviewOriginalSound: true,
    undetectedSpeechPossible: true,
  };
  const detail = await invoke("project", { projectId }, permissions);
  expect(detail).toMatchObject({
    ok: true,
    stories: [{ kind: "sequence" }, item],
  });
  const summary = await invoke("projects", {}, permissions);
  expect(summary).toMatchObject({
    ok: true,
    projects: [{ stories: [{ kind: "sequence" }, item] }],
  });
  expect(JSON.stringify([detail, summary])).not.toMatch(
    /privado|privada|bytes-privados/,
  );
});

test("MCP discovers and proposes one whole passage without exporting or disclosing labels", async () => {
  const { p, env, projectId, db } = await workspace();
  p.catalog = {
    ...p.catalog!,
    clips: [
      {
        ...clip("scan"),
        frames: 3600,
        hasAudio: false,
        transcript: null,
        moments: [],
      },
    ],
  };
  p.edl = compile(assemble(p.catalog), p.catalog, p.revision);
  db.update(p, "succeeded");
  const { call, send } = await connect(env, "--propose-only");
  const state = await call("project", { projectId });
  expect(state).toHaveProperty("recordingWindow", {
    startFrame: 0,
    lastStartFrame: 3510,
    durationFrames: 90,
  });
  const request = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
  };
  expect(
    await call("director", {
      ...request,
      message: "Empieza la grabación en 2:00",
    }),
  ).toMatchObject({
    ok: false,
    recovery: { effect: "unchanged", next: { kind: "read_project" } },
  });
  const response = await call("director", {
    ...request,
    message: "Empieza la grabación en 1:09,40",
  });
  expect(response).toMatchObject({
    ok: true,
    operations: ["passage"],
    command: { action: "propose" },
  });
  expect(JSON.stringify(response)).not.toContain("privad");
  expect(await send(response.command)).toMatchObject({ ok: true });
  const result = await call("project", { projectId });
  expect(result).toHaveProperty("proposal.acts.0.0.inFrame", 2082);
  expect(result).toHaveProperty("acts.0.0.inFrame", 0);
  expect(result).not.toHaveProperty("recordingWindow");
  expect(db.get(projectId).revision).toBe(p.revision);
});

test("chooseStory conserva la grabación protegida y solo sustituye una foto parecida libre con autorización", async () => {
  const { db, p, env, projectId } = await workspace();
  const photo = (id: string) => ({
    ...clip(id),
    photo: true,
    transcript: null,
    sourceHash: id,
    hasAudio: false,
    signature: "07".repeat(108),
  });
  p.catalog = {
    ...p.catalog!,
    targetFrames: 120,
    clips: [
      photo("first"),
      photo("favorite"),
      photo("cutaway"),
      photo("last"),
      { ...photo("duplicate"), sourceHash: "first" },
      { ...photo("short"), frames: 15 },
      { ...photo("other"), signature: "01".repeat(108) },
      { ...photo("invalid"), hasAudio: true },
      { ...clip("voice"), signature: "07".repeat(108) },
    ],
  };
  const cut = { inFrame: 0, outFrame: 30, keepOriginalAudio: false };
  const voice = {
    ...cut,
    clipId: "voice",
    outFrame: 60,
    keepOriginalAudio: true,
    cutawayPhotoId: "cutaway",
    muteMusic: true,
    originalReduction: 6 as const,
  };
  const edl = {
    ...compile(
      {
        acts: [
          [{ ...cut, clipId: "first" }],
          [voice],
          [{ ...cut, clipId: "last" }],
        ],
      },
      p.catalog,
      1,
      false,
    ),
    keptMoment: { ...voice, sourceHash: "huella" },
  };
  p.targetFrames = 120;
  p.discover = true;
  p.edl = undefined;
  p.stories = [{ id: "idea", kind: "voice", title: "Voz", detail: "", edl }];
  db.update(p, "succeeded");
  const order = {
    projectId,
    commandId: "prefer",
    expectedRevision: 1,
    action: "chooseStory",
    runId: p.run.id,
    storyId: "idea",
    photoChoices: [{ cutId: "0-0", clipId: "favorite" }],
  };
  for (const clipId of [
    "first",
    "cutaway",
    "last",
    "duplicate",
    "short",
    "other",
    "invalid",
    "voice",
    "missing",
  ])
    expect(() =>
      db.command({ ...order, photoChoices: [{ cutId: "0-0", clipId }] }),
    ).toThrow(/foto/i);
  for (const cutId of ["1-0", "unknown"])
    expect(() =>
      db.command({ ...order, photoChoices: [{ cutId, clipId: "favorite" }] }),
    ).toThrow(/foto/i);
  for (const cutId of ["0-0", "2-0"])
    expect(() =>
      db.command({
        ...order,
        photoChoices: [...order.photoChoices, { cutId, clipId: "favorite" }],
      }),
    ).toThrow(/foto/i);
  expect(() => db.command({ ...order, runId: "old" })).toThrow(/selección/);
  expect(cli(env, ["command"], order)).toMatchObject(rejected("read_only"));
  expect(cli(env, ["command", "--propose-only"], order)).toMatchObject(
    rejected("proposal_only"),
  );
  expect(db.get(projectId).stories?.[0].edl).toEqual(edl);
  const applied = cli(env, ["command", "--write"], order);
  expect(applied).toMatchObject({
    ok: true,
    receipt: { projectId, revision: 1 },
  });
  expect(db.command(order)).toEqual(applied.receipt);
  expect(() => db.command({ ...order, commandId: "again" })).toThrow();
  const expected = structuredClone(edl);
  Object.assign(expected.acts[0][0], { clipId: "favorite" });
  expect(db.get(projectId).edl).toEqual(expected);
});

async function windStudio() {
  const { db, p, env, projectId } = await workspace();
  const recording = {
    ...clip("alpha"),
    voice: [],
    laughter: [],
    transcript: null,
  };
  p.catalog = { ...p.catalog!, clips: [recording] };
  p.protectVoices = true;
  p.discover = true;
  p.editingDigests = { alpha: hash("all files") };
  p.fieldRecording = hash("recording");
  p.edl = undefined;
  const draft = {
    acts: [0, 30, 60].map((inFrame) => [
      {
        clipId: "alpha",
        inFrame,
        outFrame: inFrame + 30,
        keepOriginalAudio: true,
        muteMusic: true,
      },
    ]),
  };
  const edl = compile(draft, p.catalog, 1, false);
  const option = {
    id: "listen",
    kind: "ambience" as const,
    title: "El viento privado",
    detail: "",
    edl,
    soundExcerpt: {
      clipId: "alpha",
      inFrame: 0,
      outFrame: 90,
      clipSnapshot: hash(recording),
    },
  };
  p.stories = [
    { ...option, id: "first", kind: "sequence", soundExcerpt: undefined },
    option,
  ];
  db.update(p, "succeeded");
  return {
    db,
    p,
    env,
    projectId,
    draft,
    order: {
      action: "chooseStory",
      projectId,
      expectedRevision: 1,
      commandId: "wind",
      runId: p.run.id,
      storyId: option.id,
      reduceWind: true,
    },
  };
}

test("CLI limits wind to the checked recording, preserves opt-in on retries and keeps labels local", async () => {
  const { db, env, projectId, order } = await windStudio();
  const read = () => cli(env, ["project"], { projectId });
  const state = read();
  expect(state.stories[0]).not.toHaveProperty("canReduceWind");
  expect(state.stories[1]).toMatchObject({
    canReduceWind: true,
    reviewOriginalSound: true,
    undetectedSpeechPossible: true,
  });
  expect(JSON.stringify(state)).not.toMatch(privateData);
  expect(() => db.command({ ...order, storyId: "first" })).toThrow(/viento/);
  expect(() => db.command({ ...order, runId: "old" })).toThrow(/selección/);
  const applied = cli(env, ["command", "--write"], order);
  expect(applied.ok).toBe(true);
  expect(db.command(order)).toEqual(applied.receipt);
  expect(read().finish.reduceWind).toBe(true);
  expect(() => db.command({ ...order, reduceWind: undefined })).toThrow();
});

test.each(["edit", "save"] as const)(
  "wind clears when a shot card changes the approved take via %s",
  async (action) => {
    const { db, projectId, draft, order } = await windStudio();
    db.command(order);
    const chosen = db.claim(projectId)!;
    db.update(chosen, "succeeded");
    const [a, b, c] = draft.acts;
    db.command({
      action,
      projectId,
      expectedRevision: 1,
      commandId: "change",
      ...(action === "edit"
        ? { cutId: "0-0", change: { op: "audio", keep: false } }
        : { draft: { acts: [b, a, c] } }),
    });
    const edited = db.get(projectId);
    expect(edited.finish).not.toHaveProperty("reduceWind");
    expect(edited.finish?.title).toBe("Título privado");
    expect(edited.revision).toBe(2);
  },
);

test("a similar manual timeline cannot turn on wind without a reviewed story", async () => {
  const { db, projectId, p, draft, order } = await windStudio();
  const { reduceWind, ...plain } = order;
  db.command({ ...plain, storyId: "first" });
  const chosen = db.claim(projectId)!;
  db.update(chosen, "succeeded");
  expect(() =>
    db.command({
      action: "save",
      projectId,
      expectedRevision: 1,
      commandId: "fake",
      draft,
      finish: { ...p.finish, reduceWind: true },
    }),
  ).toThrow(/viento/);
});

test("a new mix in a scene shows wind off for approval and preserves the current mix until accepted", async () => {
  const { db, projectId, order } = await windStudio();
  db.command(order);
  const chosen = db.claim(projectId)!;
  db.update(chosen, "succeeded");
  const base = { projectId, expectedRevision: 1 };
  db.command({
    ...base,
    action: "scene",
    commandId: "onward",
    cutId: "0-0",
    instruction: "sin audio",
  });
  const review = db.get(projectId);
  expect(review.finish?.reduceWind).toBe(true);
  expect(review.proposalFinish).toMatchObject({ color: "sun" });
  expect(review.proposalFinish).not.toHaveProperty("reduceWind");
  db.command({
    ...base,
    action: "accept",
    commandId: "accept",
    proposalId: review.proposalId,
  });
  expect(db.get(projectId).finish).not.toHaveProperty("reduceWind");
});

test("CLI and MCP prepare wind changes without altering a saved version", async () => {
  const { db, projectId, order, env } = await windStudio();
  const { reduceWind, ...plain } = order;
  db.command(plain);
  const chosen = db.claim(projectId)!;
  chosen.finish = undefined;
  db.update(chosen, "succeeded");
  const base = {
    projectId,
    expectedRevision: chosen.revision,
    expectedCatalogHash: chosen.edl!.catalogHash,
  };
  const request = { ...base, message: "Reduce el viento" };
  const prepared = cli(env, ["director"], request);
  expect(prepared).toMatchObject({
    ok: true,
    operations: ["reduceWind"],
    command: { ...base, action: "propose", finish: { reduceWind: true } },
    recovery: {
      effect: "unchanged",
      next: { kind: "review_draft", askHuman: true },
    },
  });
  expect(db.get(projectId).proposalId).toBeUndefined();
  expect(
    cli(env, ["director"], { ...request, expectedCatalogHash: "viejo" }),
  ).toMatchObject(rejected("catalog_changed"));
  const { call, send } = await connect(env, "--propose-only");
  expect(
    await call("director", {
      ...request,
      message: "Reduce el viento y título: Mar",
    }),
  ).toMatchObject({
    ok: false,
    recovery: { next: { kind: "clarify_request" } },
  });
  const unchanged = {
    ...prepared.command,
    commandId: "sin-cambios",
    finish: { ...prepared.command.finish },
  };
  delete unchanged.finish.reduceWind;
  expect(
    await call("director", {
      ...request,
      message: "Quita el filtro de viento",
    }),
  ).toMatchObject({
    ok: false,
    error: {
      code: "no_change",
      message: expect.stringContaining("versión guardada"),
    },
    recovery: { next: { kind: "leave_as_is" } },
  });
  expect(await send(unchanged)).toMatchObject({
    ...rejected("no_change"),
    recovery: { effect: "unchanged", next: { kind: "leave_as_is" } },
  });
  expect(db.get(projectId).proposalId).toBeUndefined();
  expect(await send(prepared.command)).toMatchObject({ ok: true });
  expect(await call("director", request)).toMatchObject(
    rejected("pending_proposal"),
  );
  const staged = db.get(projectId);
  expect(staged.finish).toBeUndefined();
  expect(staged.proposalFinish?.reduceWind).toBe(true);
  db.command({
    projectId,
    expectedRevision: base.expectedRevision,
    action: "accept",
    commandId: "accept-wind",
    proposalId: staged.proposalId,
  });
  db.update(db.claim(projectId)!, "succeeded");
  const filtered = db.get(projectId);
  expect(await call("director", request)).toMatchObject(
    rejected("stale_revision"),
  );
  expect(
    await call("director", {
      ...base,
      expectedRevision: filtered.revision,
      message: "Deja el sonido original sin filtro",
    }),
  ).toMatchObject({
    ok: true,
    operations: ["reduceWind"],
    command: { action: "propose", finish: { color: "natural" } },
  });
  expect(db.get(projectId)).toEqual(filtered);
});

test("one photo proposal can invite a private owner review from CLI or MCP", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  const source = {
    ...clip("alpha"),
    moments: [],
    transcript: [{ inFrame: 22, outFrame: 34, text: "Palabras privadas" }],
  };
  const photo = { ...clip("foto"), hasAudio: false, photo: true };
  p.catalog = { ...p.catalog!, clips: [source, photo] };
  const shot = (
    clipId: string,
    inFrame: number,
    outFrame: number,
    keepOriginalAudio: boolean,
  ) => ({ clipId, inFrame, outFrame, keepOriginalAudio });
  const acts = [
    [shot("alpha", 0, 60, true)],
    [shot("alpha", 60, 75, false)],
    [shot("foto", 0, 15, false)],
  ];
  p.edl = compile({ acts }, p.catalog, p.revision);
  publish();
  const reviewer = await connect(env, "--write");
  const proposer = await connect(env, "--propose-only");
  const base = { projectId, expectedRevision: p.revision };
  const result = await proposer.call("director", {
    ...base,
    expectedCatalogHash: p.edl.catalogHash,
    message: "Pon la foto c2 en la toma 1",
  });
  expect(result.ok).toBe(true);
  const request = { ...(result.command as object), reviewAnswerFor: "0-0" };
  expect(cli(env, ["command", "--propose-only"], request).ok).toBe(true);
  expect(await reviewer.send(request)).toEqual(await proposer.send(request));
  const pending = db.get(projectId);
  const ownerReview = ownerDestination(pending, "pending_proposal");
  expect(ownerReview).toBeDefined();
  for (const tool of [proposer, reviewer]) {
    const result = await tool.call("project", { projectId });
    expect(result.proposal).toEqual({ reviewAnswerFor: "0-0", ownerReview });
    expect(JSON.stringify(result.proposal)).not.toMatch(
      /inFrame|sourceHash|huella|privad|voice|transcript/i,
    );
  }
  const accept = {
    ...base,
    action: "accept",
    proposalId: pending.proposalId,
    commandId: "accept-photo",
  };
  const blocked = await reviewer.send(accept);
  expect(blocked).toEqual(cli(env, ["command", "--write"], accept));
  expect(blocked).toMatchObject({
    ok: false,
    recovery: {
      effect: "unchanged",
      ownerReview,
      next: { kind: "review_proposal", askHuman: true },
    },
  });
  const forged = {
    ...accept,
    expectedCatalogHash: p.edl.catalogHash,
    keepAnswer: { ...acts[0][0], sourceHash: source.sourceHash },
  };
  expect(await reviewer.send(forged)).toMatchObject(rejected("invalid_input"));
  expect(await proposer.send(forged)).toMatchObject(rejected("proposal_only"));
  expect(db.get(projectId)).toEqual(pending);
  expect(
    (
      await reviewer.send({
        ...accept,
        action: "discard",
        commandId: "discard-photo",
      })
    ).ok,
  ).toBe(true);
  expect((await reviewer.send({ ...request, commandId: "new-photo" })).ok).toBe(
    true,
  );
  expect(await reviewer.send(accept)).toMatchObject(rejected("stale_proposal"));
}, 30000);

test("CLI proposes a pause inside a shot and exposes it only in the approved revision after acceptance", async () => {
  const { db, p, env, projectId, publish } = await workspace();
  const acts = ["alpha", "beta", "alpha"].map((clipId, i) => [
    {
      clipId,
      inFrame: i === 2 ? 30 : 0,
      outFrame: i === 2 ? 60 : 30,
      keepOriginalAudio: true,
    },
  ]);
  p.edl = compile({ acts }, p.catalog!, p.revision);
  publish();
  const musicPause = { inFrame: 16, outFrame: 22 };
  const draft = { acts: [[{ ...acts[0][0], musicPause }], acts[1], acts[2]] };
  const base = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl.catalogHash,
  };
  const propose = {
    ...base,
    action: "propose",
    commandId: "music-passage",
    draft,
  };
  expect(cli(env, ["command", "--propose-only"], propose)).toMatchObject({
    ok: true,
  });
  const pending = db.get(projectId);
  expect(pending.edl).toEqual(p.edl);
  const read = cli(env, ["project"], { projectId });
  expect(read.proposal.acts[0][0].musicPause).toEqual(musicPause);
  expect(read.acts[0][0].musicPause).toBeUndefined();
  const accept = {
    projectId,
    expectedRevision: p.revision,
    action: "accept",
    commandId: "approve-pause",
    proposalId: pending.proposalId,
  };
  expect(cli(env, ["command", "--propose-only"], accept)).toMatchObject(
    rejected("proposal_only"),
  );
  expect(cli(env, ["command", "--write"], accept)).toMatchObject({ ok: true });
  expect(db.get(projectId).edl?.acts[0][0].musicPause).toEqual(musicPause);
});

test("a numbered still swap passes from CLI director to proposal-only MCP and explicit acceptance", async () => {
  const { db, p, projectId, env, publish } = await workspace();
  numberedAlbum(p);
  p.edl = {
    ...p.edl!,
    keptMoment: keepShot(p.edl!.acts[0][0], p.catalog!, p.edl!.acts.flat()),
    acts: p.edl!.acts.map((act, i) =>
      Arr.map(act, (cut) => ({ ...cut, locked: i === 2, cutId: "owner-" + i })),
    ),
  };
  publish();
  const sql = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"));
  onTestFinished(() => sql.close());
  function changeProject(next: Project) {
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(next), projectId);
  }
  const base = {
    projectId,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
  };
  const request = { ...base, message: "Termina con la foto 4" };
  const prepared = cli(env, ["director"], request);
  const comparison = {
    shot: 3,
    beforePhoto: 3,
    afterPhoto: 4,
    startFrame: 90,
    endFrame: 120,
    muteMusic: true,
  };
  expect(prepared).toMatchObject({
    ok: true,
    photoReplacement: comparison,
    command: { ...base, action: "propose" },
  });
  expect(prepared.command).not.toHaveProperty("finish");
  expect(JSON.stringify(prepared)).not.toMatch(privateData);
  expect(db.get(projectId).proposalId).toBeUndefined();
  const { send, call } = await connect(env, "--propose-only");
  expect(
    await call("director", { ...request, expectedRevision: 99 }),
  ).toMatchObject(rejected("stale_revision"));
  expect(
    await call("director", { ...request, expectedCatalogHash: "viejo" }),
  ).toMatchObject(rejected("catalog_changed"));
  const saved = db.get(projectId);
  expect(
    await send({
      ...prepared.command,
      commandId: "same-photo",
      draft: { acts: clean(saved.edl!) },
    }),
  ).toMatchObject(rejected("no_change"));
  expect(db.get(projectId).proposalId).toBeUndefined();
  changeProject({ ...saved, indexErrors: { "still-4": "análisis pendiente" } });
  expect(await send(prepared.command)).toMatchObject(
    rejected("stale_revision"),
  );
  expect(db.get(projectId).proposalId).toBeUndefined();
  changeProject(saved);
  expect(await send(prepared.command)).toMatchObject({ ok: true });
  const staged = db.get(projectId);
  expect(staged.edl).toEqual(p.edl);
  expect(staged.proposal!.keptMoment).toEqual(saved.edl!.keptMoment);
  expect(staged.proposal!.acts).toEqual([
    p.edl!.acts[0],
    p.edl!.acts[1],
    [{ ...p.edl!.acts[2][0], clipId: "still-4" }],
  ]);
  expect(await call("project", { projectId })).toMatchObject({
    proposal: { photoReplacement: comparison },
  });
  const accept = {
    projectId,
    expectedRevision: p.revision,
    commandId: "accept-photo",
    action: "accept",
    proposalId: staged.proposalId,
  };
  expect(await send(accept)).toMatchObject(rejected("proposal_only"));
  expect(
    cli(env, ["command", "--write"], {
      ...accept,
      proposalId: "stale",
    }),
  ).toMatchObject(rejected("stale_proposal"));
  changeProject({
    ...staged,
    catalog: {
      ...staged.catalog!,
      clips: Arr.reverse(staged.catalog!.clips),
    },
  });
  expect(cli(env, ["command", "--write"], accept)).toMatchObject(
    rejected("catalog_changed"),
  );
  expect(db.get(projectId).proposalId).toBe(staged.proposalId);
  changeProject(staged);
  expect(cli(env, ["command", "--write"], accept)).toMatchObject({
    ok: true,
  });
  expect(db.get(projectId)).toMatchObject({
    run: { operation: "save" },
    edl: staged.proposal,
    finish: p.finish,
  });
});
