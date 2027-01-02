import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  familyFileBytes,
  familyFormat,
  readFamilyManifest,
  type Claim,
} from "../src/family-contribution";
import { reviewFamilyFiles } from "../src/family-review";
import { applyYearChange, emptyNotes } from "../src/server/editorial/years";
import {
  familyMarker,
  stageFamilyOriginals,
} from "../src/server/family/source";
import type { Catalog } from "../src/schemas/contracts";

const base = mkdtempSync(join(tmpdir(), "heirloom-family-"));
const work = join(base, "work"),
  inputs = join(base, "imports");
let receive: typeof import("../src/server/functions/import.server").receive;
let db: typeof import("../src/server/jobs/db");
let photo: File, video: File, first: Claim, second: Claim;
const json = (entries: Claim[]) => JSON.stringify({ ...familyFormat, entries });
const document = (entries: Claim[], name = "ficha.json") =>
  new File([json(entries)], name);
async function describe(
  file: File,
  credit: string,
  context: string,
): Promise<Claim> {
  return {
    sourceHash: createHash("sha256")
      .update(Buffer.from(await file.arrayBuffer()))
      .digest("hex"),
    credit,
    context,
    size: file.size,
    name: file.name,
  };
}
function copy(
  files: File[],
  body: string,
  headers: Record<string, string> = {},
) {
  const form = new FormData();
  form.append("manifest", body);
  files.forEach((file) => form.append("media", file));
  return receive(
    new Request("http://127.0.0.1:3774/api/import", {
      method: "POST",
      body: form,
      headers: {
        "X-Heirloom-Import": "1",
        "X-Heirloom-Family": "1",
        ...headers,
      },
    }),
  );
}
beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", inputs);
  ({ receive } = await import("../src/server/functions/import.server"));
  db = await import("../src/server/jobs/db");
  const fixture = (name: string, args: string[]) => {
    const dest = join(base, name);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=96x64:r=15:d=2",
      ...args,
      "-threads",
      "1",
      dest,
    ]);
    return new File([readFileSync(dest)], name);
  };
  photo = fixture("retrato.jpg", ["-frames:v", "1"]);
  video = fixture("voces.mp4", [
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=330:duration=2",
    "-c:a",
    "aac",
    "-c:v",
    "libx264",
  ]);
  first = await describe(photo, "Tía Julia", "El día de la feria");
  second = await describe(video, "Tío Luis", "Una conversación");
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});
test("strict versioned return rejects path claims, missing permission, duplicate digests and over-limit media", () => {
  for (const invalid of [
    { ...familyFormat, permission: "public", entries: [first] },
    { ...familyFormat, entries: [first, first] },
    { ...familyFormat, entries: [{ ...first, name: "../otra.jpg" }] },
    { ...familyFormat, entries: [{ ...first, size: familyFileBytes + 1 }] },
    { ...familyFormat, entries: [{ ...first, clarification: "spoof" }] },
    { ...familyFormat, entries: [{ ...first, credit: "  " }] },
  ])
    expect(() => readFamilyManifest(JSON.stringify(invalid))).toThrow("ficha");
});
test("browser review matches renamed bytes independently, marks conflicting credit and avoids extra copies", async () => {
  const renamed = new File([photo], "otra.jpeg");
  const files = [
    document([first, second]),
    document([{ ...second, credit: "Otra persona" }], "otra.json"),
    renamed,
    photo,
    new File(["extra"], "extra.jpg"),
    new File(["wrong"], "rota.json"),
  ];
  const result = await reviewFamilyFiles(files, new AbortController().signal);
  expect(result).toMatchObject({ ignored: 2, unreadable: 1 });
  expect(result.rows[0].file).toBe(renamed);
  expect(result.rows[1]).toMatchObject({
    problem: expect.stringContaining("dos fichas"),
  });
  expect(result.rows[1].file).toBeUndefined();
  await expect(reviewFamilyFiles(files, AbortSignal.abort())).rejects.toThrow();
});
test("local approval verifies the actual media and every selected digest before publishing; errors leave no batch", async () => {
  const renamed = new File([video], "voces.jpg");
  const fake = new File(["not a video"], "roto.mp4");
  const invalid = [
    await copy([photo], json([second])),
    await copy([photo, video], json([first])),
    await copy([photo, photo], json([first, second])),
    await copy([photo], json([{ ...first, size: first.size + 1 }])),
    await copy([renamed], json([await describe(renamed, "Luis", "")])),
    await copy([fake], json([await describe(fake, "Luis", "")])),
    await copy(
      [photo],
      JSON.stringify({ ...familyFormat, version: 3, entries: [first] }),
    ),
  ];
  expect(invalid.map((r) => r.status)).toEqual(invalid.map(() => 400));
  expect(await invalid[5].json()).toEqual({ invalidIndex: 0 });
  expect(
    (await copy([photo], json([first]), { Origin: "https://example.invalid" }))
      .status,
  ).toBe(403);
  expect(readdirSync(inputs)).toEqual([]);
});
test("racing identical approvals make one immutable batch; project identity, permission and notebook use the ordinary create path", async () => {
  const ordered = [first, second].sort((a, b) =>
    b.sourceHash.localeCompare(a.sourceHash),
  );
  const canonical = ordered.map(
    (row) => row.sourceHash + "." + (row === first ? "jpg" : "mp4"),
  );
  expect((await copy([photo, video], json(ordered))).status).toBe(200);
  const responses = await Promise.all([
    copy([photo, video], json([first, second])),
    copy([video, photo], json([second, first])),
  ]);
  expect(responses.map((r) => r.status)).toEqual([200, 200]);
  const ids = await Promise.all(responses.map((r) => r.json()));
  expect(ids[0]).toEqual(ids[1]);
  const [folder] = readdirSync(inputs),
    dir = join(inputs, folder);
  expect(db.sources().folders).toEqual([
    {
      id: ids[0].folderId,
      label: folder,
      fromGoogle: false,
      familyLocal: true,
    },
  ]);
  expect(readdirSync(dir).sort()).toEqual(
    [
      familyMarker,
      first.sourceHash + ".jpg",
      second.sourceHash + ".mp4",
    ].sort(),
  );
  expect(readFileSync(join(dir, second.sourceHash + ".mp4"))).toEqual(
    Buffer.from(await video.arrayBuffer()),
  );
  const order = {
    action: "create",
    commandId: "family-review",
    name: "Recuerdos",
    folderId: ids[0].folderId,
    musicId: "walzer-tender",
    photos: false,
    targetFrames: 90,
  };
  expect(() =>
    db.command({ ...order, mode: "automatic", consent: true }),
  ).toThrow(/uso local/);
  const opened = db.familyPreview(order.folderId, first.sourceHash);
  expect(opened.type).toBe("image/jpeg");
  expect(opened.bytes).toEqual(Buffer.from(await photo.arrayBuffer()));
  expect(() => db.familyPreview(order.folderId, "1".repeat(64))).toThrow();
  expect(() => db.familyPreview(order.folderId, "wrong")).toThrow();
  const result = db.command(order);
  const p = db.get(result.projectId);
  expect(p.photos).toBe(true);
  expect(p.familyFiles).toEqual(canonical);
  const { selectionFiles } = await import("../src/server/jobs/selection");
  expect(selectionFiles(dir, false, p)).toEqual(canonical);
  expect(
    db.familyChoices(order.folderId).map((item) => item.sourceHash),
  ).toEqual(ordered.map((e) => e.sourceHash));
  const onlyPhoto = db.command({
    ...order,
    commandId: "just-photo",
    familySelection: [first.sourceHash],
  });
  expect(db.get(onlyPhoto.projectId)).toMatchObject({
    photos: true,
    familyFiles: [first.sourceHash + ".jpg"],
  });
  const onlyVideo = db.command({
    ...order,
    commandId: "just-video",
    photos: true,
    familySelection: [second.sourceHash],
  });
  expect(db.get(onlyVideo.projectId)).toMatchObject({
    photos: false,
    familyFiles: [second.sourceHash + ".mp4"],
  });
  expect(() =>
    db.command({
      ...order,
      commandId: "foreign",
      familySelection: ["1".repeat(64)],
    }),
  ).toThrow(/selección/);
  const savedReceipt = readFileSync(join(dir, familyMarker));
  writeFileSync(join(dir, familyMarker), "temporarily unavailable");
  expect(db.command(order)).toEqual(result);
  const legacy = JSON.parse(savedReceipt.toString());
  writeFileSync(
    join(dir, familyMarker),
    JSON.stringify({ version: 1, entries: legacy.entries }),
  );
  const fromLegacy = db.command({ ...order, commandId: "older-receipt" });
  expect(db.get(fromLegacy.projectId).familyFiles).toEqual(canonical);
  writeFileSync(join(dir, familyMarker), savedReceipt);
  expect(db.get(result.projectId).familyLocal).toBe(true);
  expect(
    db.canSendAi({
      ...db.get(result.projectId),
      run: { ...db.get(result.projectId).run, status: "running" },
    }),
  ).toBe(false);
  const { askStudio } = await import("../src/server/agent/turn.server");
  const localUrl = "http://127.0.0.1:3774";
  const reply = await askStudio(
    new Request(localUrl, { method: "POST", headers: { origin: localUrl } }),
    {
      projectId: result.projectId,
      expectedRevision: result.revision,
      expectedCatalogHash: "",
      provider: "openai",
      message: "Ajusta el plano",
      shot: 1,
      context: [],
      remote: true,
      useAnalysisKey: false,
    },
  );
  expect(reply).toMatchObject({
    error: true,
    answer: expect.stringContaining("uso local"),
  });
  expect(JSON.stringify(db.projects())).not.toMatch(/Julia|Luis|conversación/);
  const { readStore, readRow } =
    await import("../src/server/editorial/year-store");
  const { state, revision } = readStore(work, (sql) =>
    readRow(result.projectId, sql),
  );
  expect(revision).toBe(1);
  expect(state.contributions).toEqual(
    expect.arrayContaining([
      {
        sourceHash: first.sourceHash,
        credit: first.credit,
        context: first.context,
      },
    ]),
  );
  const catalog: Catalog = {
    version: 1,
    projectId: result.projectId,
    fps: 30,
    targetFrames: 90,
    clips: [
      {
        sourceHash: first.sourceHash,
        clipId: first.sourceHash,
        frames: 90,
        hasAudio: false,
        description: "Fuente 1",
        proxyId: "photo.mp4",
        keyframeIds: ["a.jpg", "b.jpg", "c.jpg"],
        transcript: null,
        voice: null,
        laughter: null,
        emotionScore: null,
        visualQuality: null,
      },
    ],
  };
  const corrected = applyYearChange(state, catalog, {
    kind: "clarify",
    sourceHash: first.sourceHash,
    text: "Era el mercado.",
  });
  expect(
    corrected.contributions?.find((r) => r.sourceHash === first.sourceHash),
  ).toEqual({
    sourceHash: first.sourceHash,
    credit: first.credit,
    context: first.context,
    clarification: "Era el mercado.",
  });
  expect(applyYearChange(corrected, catalog, { kind: "clear" })).toEqual({
    ...emptyNotes,
    contributions: corrected.contributions,
  });
  expect(() =>
    applyYearChange(corrected, catalog, {
      kind: "clarify",
      sourceHash: second.sourceHash,
      text: "otra",
    }),
  ).toThrow(/catálogo/);
  writeFileSync(join(dir, "extra.mp4"), Buffer.from(await video.arrayBuffer()));
  expect(selectionFiles(dir, true, p)).toEqual(canonical);
  expect(selectionFiles(dir, false)).toEqual(canonical);
  const current = JSON.parse(readFileSync(join(dir, familyMarker), "utf8"));
  writeFileSync(
    join(dir, familyMarker),
    JSON.stringify({
      ...current,
      files: [first.sourceHash + ".mp4", second.sourceHash + ".mp4"],
    }),
  );
  expect(() => db.command({ ...order, commandId: "changed-receipt" })).toThrow(
    /cambió/,
  );
  writeFileSync(join(dir, familyMarker), JSON.stringify(current));
  const staged = stageFamilyOriginals(
    dir,
    base,
    canonical,
    new AbortController().signal,
  );
  writeFileSync(join(dir, second.sourceHash + ".mp4"), "copia modificada");
  expect(() => db.command({ ...order, commandId: "changed-bytes" })).toThrow(
    /contenido cambió/,
  );
  expect(() =>
    stageFamilyOriginals(
      dir,
      mkdtempSync(join(base, "job-")),
      canonical,
      new AbortController().signal,
    ),
  ).toThrow(/contenido cambió/);
  expect(readFileSync(join(staged, second.sourceHash + ".mp4"))).toEqual(
    Buffer.from(await video.arrayBuffer()),
  );
  expect((await copy([video, photo], json([first, second]))).status).toBe(400);
  expect(readFileSync(join(dir, second.sourceHash + ".mp4"), "utf8")).toBe(
    "copia modificada",
  );
  const { processJob } = await import("../src/server/effect/pipeline/run");
  await processJob(db.claim(onlyVideo.projectId)!);
  expect(db.get(onlyVideo.projectId).run).toMatchObject({
    status: "failed",
    error: expect.stringContaining("contenido cambió"),
  });
  expect(db.get(onlyVideo.projectId).catalog).toBeUndefined();
  expect(readdirSync(inputs)).toEqual([folder]);
});

test("concurrent first arrivals keep one review order on later retries", async () => {
  const a = { ...first, credit: "Otro lote" },
    b = { ...second, credit: "Segunda persona" };
  const responses = await Promise.all([
    copy([video, photo], json([a, b])),
    copy([photo, video], json([b, a])),
  ]);
  expect(responses.map((r) => r.status)).toEqual([200, 200]);
  const ids = await Promise.all(responses.map((r) => r.json()));
  expect(ids[0]).toEqual(ids[1]);
  const stored = db
    .familyChoices(ids[0].folderId)
    .map((item) => item.sourceHash);
  expect(stored).toHaveLength(2);
  const reversed = stored[0] === a.sourceHash ? [b, a] : [a, b];
  expect((await copy([video, photo], json(reversed))).status).toBe(200);
  expect(
    db.familyChoices(ids[0].folderId).map((item) => item.sourceHash),
  ).toEqual(stored);
});

test("a folder credit requires opt-in, affects only future projects from the same accepted folder, and can be reset", async () => {
  const original = {
    ...first,
    credit: "Crédito recibido",
    context: "Relato recibido",
  };
  const submission = await copy([photo, video], json([original, second]));
  const { folderId } = await submission.json();
  const folder = db.sources().folders.find((f) => f.id === folderId)!;
  const receipt = join(inputs, folder.label, familyMarker);
  const bytes = readFileSync(receipt);
  const otherId = (
    await (
      await copy([photo], json([{ ...original, context: "Otro relato" }]))
    ).json()
  ).folderId;
  const { getYearNotes, editYears } =
    await import("../src/server/functions/years.server");
  const create = (id: string, source = folderId) => {
    const { projectId } = db.command({
      action: "create",
      commandId: id,
      name: id,
      folderId: source,
      musicId: "walzer-tender",
      targetFrames: 90,
    });
    const p = db.claim(projectId)!;
    p.catalog = {
      version: 1,
      projectId,
      fps: 30,
      targetFrames: 90,
      clips: [
        {
          sourceHash: original.sourceHash,
          clipId: original.sourceHash,
          photo: true,
          frames: 120,
          hasAudio: false,
          proxyId: "source.mp4",
          keyframeIds: ["a.jpg", "b.jpg", "c.jpg"],
          description: "Foto",
          transcript: null,
          voice: null,
          laughter: null,
          emotionScore: null,
          visualQuality: null,
        },
      ],
    };
    expect(db.update(p, "succeeded")).toBe(true);
    return projectId;
  };
  const owner = create("folder-credit-owner");
  const existing = create("folder-credit-existing");
  const read = (id: string) => getYearNotes(id).contributions[0];
  const apply = (credit: string, reuse = false) =>
    editYears({
      projectId: owner,
      expectedRevision: getYearNotes(owner).revision,
      action: {
        kind: "clarify",
        sourceHash: original.sourceHash,
        text: "Aclaración privada del proyecto",
        credit,
        ...(reuse
          ? {
              reuseCredit: true,
              expectedFolderCredit:
                getYearNotes(owner).folderCredits[original.sourceHash] ??
                original.credit,
            }
          : {}),
      },
    });
  apply("Solo aquí");
  expect(db.familyChoices(folderId)[0].credit).toBe(original.credit);
  expect(read(create("folder-credit-no-consent")).credit).toBe(original.credit);
  const stale = db.familyChoices(folderId)[0].creditReview;
  apply("Nombre corregido", true);
  const otherBefore = getYearNotes(existing);
  const staleCorrection = {
    projectId: existing,
    expectedRevision: otherBefore.revision,
    action: {
      kind: "clarify",
      sourceHash: original.sourceHash,
      text: "Un detalle",
      credit: original.credit,
      reuseCredit: true,
      expectedFolderCredit: original.credit,
    },
  };
  expect(() => editYears(staleCorrection)).toThrow(
    /crédito de la carpeta cambió/,
  );
  expect(getYearNotes(existing)).toEqual(otherBefore);
  expect(otherBefore.folderCredits[original.sourceHash]).toBe(
    "Nombre corregido",
  );
  const count = db.projects().length;
  expect(() =>
    db.command({
      action: "create",
      commandId: "stale-credit-review",
      name: "Vista anterior",
      folderId,
      musicId: "walzer-tender",
      targetFrames: 90,
      familySelection: [original.sourceHash],
      familyCreditReview: [stale],
    }),
  ).toThrow(/créditos familiares cambiaron/);
  expect(db.projects()).toHaveLength(count);
  expect(db.familyChoices(folderId)[1].credit).toBe(second.credit);
  const { readStore, writeStore, applyFolderCredits } =
    await import("../src/server/editorial/year-store");
  expect(
    readStore(work, (sql) =>
      sql!
        .prepare("SELECT * FROM family_credit_overrides WHERE folder=?")
        .get(folderId),
    ),
  ).toEqual({
    folder: folderId,
    source_hash: original.sourceHash,
    submitted_credit: original.credit,
    credit: "Nombre corregido",
  });
  const differentClaim = {
    sourceHash: original.sourceHash,
    credit: "Otra autora",
    context: "",
  };
  expect(
    readStore(work, (sql) =>
      applyFolderCredits(sql, "main", folderId, [differentClaim]),
    ),
  ).toEqual([differentClaim]);
  writeStore(work, (sql) =>
    sql.exec(
      "CREATE TRIGGER interrupted_credit BEFORE INSERT ON memories BEGIN SELECT RAISE(ABORT,'interrupted correction'); END",
    ),
  );
  try {
    expect(() => apply("Transacción interrumpida", true)).toThrow(
      /interrupted correction/,
    );
    expect(read(owner).credit).toBe("Nombre corregido");
    expect(db.familyChoices(folderId)[0].credit).toBe("Nombre corregido");
  } finally {
    writeStore(work, (sql) => sql.exec("DROP TRIGGER interrupted_credit"));
  }

  expect(db.familyChoices(folderId)[0]).toMatchObject({
    credit: "Nombre corregido",
    context: original.context,
  });
  expect(read(create("folder-credit-after"))).toEqual({
    sourceHash: original.sourceHash,
    credit: "Nombre corregido",
    submittedCredit: original.credit,
    context: original.context,
  });
  expect(read(existing).credit).toBe(original.credit);
  expect(db.familyChoices(otherId)[0].credit).toBe(original.credit);
  expect(read(create("folder-credit-other", otherId)).credit).toBe(
    original.credit,
  );
  apply(original.credit, true);
  expect(db.familyChoices(folderId)[0].credit).toBe(original.credit);
  expect(read(create("folder-credit-reset"))).toEqual({
    sourceHash: original.sourceHash,
    credit: original.credit,
    context: original.context,
  });
  expect(
    readStore(work, (sql) =>
      sql!
        .prepare("SELECT credit FROM family_credit_overrides WHERE folder=?")
        .get(folderId),
    ),
  ).toBeUndefined();
  expect(readFileSync(receipt)).toEqual(bytes);
  renameSync(inputs, inputs + "-unmounted");
  try {
    expect(getYearNotes(owner).canReuseCredit).toBe(false);
    expect(() => apply("No hay carpeta", true)).toThrow(/crédito recibido/);
    apply("Guardado sin la carpeta");
    expect(read(owner).credit).toBe("Guardado sin la carpeta");
  } finally {
    renameSync(inputs + "-unmounted", inputs);
  }
});

test("photo account slips require explicit bounded consent and cannot relax a disputed media claim", async () => {
  const { readPhotoSlip, photoAccountPermission, photoSlipBytes } =
    await import("../src/photo-accounts");
  const story = {
    format: "heirloom-photo-account",
    version: 1,
    projectId: crypto.randomUUID(),
    permission: photoAccountPermission,
    sourceHash: first.sourceHash,
    id: "f".repeat(64),
    author: "Luz",
    text: "Era verano.",
  };
  expect(readPhotoSlip(JSON.stringify(story))).toEqual(story);
  for (const invalid of [
    { ...story, permission: undefined },
    { ...story, permission: familyFormat.permission },
    { ...story, permission: "public" },
    { ...story, version: 9 },
    { ...story, text: " " },
    { ...story, text: "X".repeat(401) },
    { ...story, author: "A".repeat(81) },
    { ...story, grantOriginal: true },
    { ...story, id: "" },
    JSON.parse(json([first])),
  ])
    expect(() => readPhotoSlip(JSON.stringify(invalid))).toThrow(/ficha/);
  expect(() =>
    readPhotoSlip(" ".repeat(photoSlipBytes) + JSON.stringify(story)),
  ).toThrow(/ficha/);
  expect(() => readFamilyManifest(JSON.stringify(story))).toThrow(/ficha/);
  const incompatible = new File(
    [
      JSON.stringify({
        ...familyFormat,
        permission: "other-use",
        entries: [first],
      }),
    ],
    "otra.json",
  );
  const batch = await reviewFamilyFiles(
    [document([first, second]), incompatible, photo, video],
    new AbortController().signal,
  );
  expect(batch.rows[0].problem).toMatch(/permiso/);
  expect(batch.rows[1].problem).toBeUndefined();
});

test("two photo accounts keep separate consent through withdrawal and opt-in offline recovery", async () => {
  const { randomUUID } = await import("node:crypto");
  const { existsSync } = await import("node:fs");
  const { photoAccountPermission } = await import("../src/photo-accounts");
  const { getFamilyNotes, getYearNotes, editYears } =
    await import("../src/server/functions/years.server");
  const { exportProject, backupNoteCount } =
    await import("../src/server/archive/export");
  const { readManifest } = await import("../src/server/archive/format");
  const { duplicateProject, verifyProject } =
    await import("../src/server/archive/restore");
  const { readStore, readRow } =
    await import("../src/server/editorial/year-store");
  const { hash } = await import("../src/server/editorial/bounds");
  const rights = { ...first, credit: "Archivo de la familia", context: "" };
  const { folderId } = await (await copy([photo], json([rights]))).json();
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=230:duration=5",
    join(inputs, "Prueba para relatos.wav"),
  ]);
  const create = (commandId: string) =>
    db.command({
      action: "create",
      commandId,
      name: commandId,
      folderId,
      musicId: hash("Prueba para relatos.wav"),
      targetFrames: 90,
      photos: true,
    }).projectId;
  const owner = create("dos-relatos");
  const project = db.claim(owner)!;
  const { processJob } = await import("../src/server/effect/pipeline/run");
  await processJob(project);
  const published = db.get(owner);
  expect(published.run.status, published.run.error).toBe("succeeded");
  expect(published.catalog!.clips).toHaveLength(1);
  const sourceHash = first.sourceHash;
  const make = (author: string, text: string) => {
    const key = randomUUID();
    const id = createHash("sha256").update(key).digest("hex");
    return {
      account: {
        format: "heirloom-photo-account",
        version: 1,
        permission: photoAccountPermission,
        projectId: owner,
        id,
        sourceHash,
        author,
        text,
      },
      withdrawal: {
        format: "heirloom-photo-withdrawal",
        version: 1,
        sourceHash,
        key,
      },
    };
  };
  const ana = make("Inés", "Ya habíamos comido cuando llegó la barca.");
  const teo = make("Mateo", "La barca trajo el pan para el almuerzo.");
  const submit = (
    projectId: string,
    slip: unknown,
    revision = getYearNotes(projectId).revision,
  ) =>
    editYears({
      projectId,
      expectedRevision: revision,
      action: { kind: "photo-slip", slip },
    });
  const count = submit(owner, ana.account);
  expect(submit(owner, ana.account)).toBe(count);
  expect(() =>
    submit(owner, { ...ana.account, text: "Dicen otra cosa." }),
  ).toThrow(/difiere/);
  expect(() =>
    submit(owner, { ...teo.account, sourceHash: second.sourceHash }),
  ).toThrow(/otra foto/);
  const sibling = create("otra-copia-de-la-misma-foto");
  const siblingState = db.claim(sibling)!;
  siblingState.catalog = { ...published.catalog!, projectId: sibling };
  db.update(siblingState, "succeeded");
  expect(() => submit(sibling, ana.account)).toThrow(/otro proyecto/);
  expect(getFamilyNotes(sibling).photoAccounts).toEqual([]);
  // Two separate files can travel through different family members. The
  // sender's withdrawal can get there before the account it refers to.
  const early = make("Nora", "Era la noche anterior.");
  const reserve = (
    slip: unknown,
    expectedRevision = getYearNotes(sibling).revision,
  ) =>
    editYears({
      projectId: sibling,
      expectedRevision,
      action: { kind: "photo-slip", slip, beforeArrival: true },
    });
  const late = { ...early.account, projectId: sibling };
  expect(() => submit(sibling, early.withdrawal)).toThrow(/no corresponde/);
  expect(() =>
    reserve({ ...early.withdrawal, sourceHash: second.sourceHash }),
  ).toThrow(/foto/);
  expect(() => reserve(late)).toThrow(/retirada/);
  expect(getFamilyNotes(sibling).photoAccounts).toEqual([]);
  const before = getYearNotes(sibling).revision;
  const registered = reserve(early.withdrawal);
  expect(registered).toBe(before + 1);
  expect(() => reserve(early.withdrawal, before)).toThrow(/otra pestaña/);
  expect(reserve(early.withdrawal)).toBe(registered);
  expect(() => submit(sibling, late)).toThrow(/se retiró/);
  expect(getFamilyNotes(sibling).photoAccounts).toEqual([
    { sourceHash, id: late.id, withdrawn: true },
  ]);
  submit(sibling, { ...teo.account, projectId: sibling });
  expect(() => reserve(teo.withdrawal)).toThrow(/revisar/);
  expect(getFamilyNotes(sibling).photoAccounts[1]).toMatchObject({
    author: "Mateo",
  });
  const original = join(
    inputs,
    db.sources().folders.find((f) => f.id === folderId)!.label,
    sourceHash + ".jpg",
  );
  renameSync(original, original + ".unplugged");
  try {
    expect(() => submit(owner, teo.account)).toThrow(/original aceptado/);
  } finally {
    renameSync(original + ".unplugged", original);
  }
  submit(owner, teo.account);
  expect(() => submit(owner, ana.withdrawal, count)).toThrow(/otra pestaña/);
  expect(() => submit(owner, { ...ana.withdrawal, key: randomUUID() })).toThrow(
    /no corresponde/,
  );
  const records = getFamilyNotes(owner).photoAccounts;
  expect(JSON.stringify(getYearNotes(owner, true))).not.toMatch(
    /photoAccounts|barca|Inés|Mateo/,
  );
  const { photoAccountLimit, readPhotoSlip } =
    await import("../src/photo-accounts");
  const full = {
    ...emptyNotes,
    photoAccounts: Array.from({ length: photoAccountLimit }, (_, i) => ({
      sourceHash,
      id: i.toString(16).padStart(64, "0"),
      withdrawn: true as const,
    })),
  };
  const nextSlip = {
    kind: "photo-slip" as const,
    slip: readPhotoSlip(JSON.stringify(teo.account)),
  };
  expect(() => applyYearChange(full, published.catalog!, nextSlip)).toThrow(
    /128 fichas/,
  );
  expect(() =>
    applyYearChange(full, published.catalog!, {
      kind: "photo-slip",
      slip: readPhotoSlip(JSON.stringify(early.withdrawal)),
      beforeArrival: true,
    }),
  ).toThrow(/128 fichas/);
  const videoOnly: Catalog = {
    ...published.catalog!,
    clips: [{ ...published.catalog!.clips[0], photo: false }],
  };
  expect(() => applyYearChange(emptyNotes, videoOnly, nextSlip)).toThrow(
    /foto del catálogo/,
  );
  expect(
    applyYearChange(
      { ...emptyNotes, photoAccounts: records },
      published.catalog!,
      { kind: "clear" },
    ).photoAccounts,
  ).toEqual(records);
  expect(records.map((r) => "text" in r && r.text)).toEqual([
    ana.account.text,
    teo.account.text,
  ]);
  expect(db.familyChoices(folderId)).toHaveLength(1);
  expect(
    JSON.stringify([db.familyChoices(folderId), db.projects()]),
  ).not.toMatch(/Inés|Mateo|barca/);

  const options = { work, inputs, originals: false, transcripts: false };
  const notes = await backupNoteCount(work, owner);
  expect(notes).toMatchObject({
    photoAccounts: { active: 2, withdrawn: 0 },
    contributions: 1,
  });
  expect(JSON.stringify(notes)).not.toContain("barca");
  const expected = {
    revision: published.revision,
    outputId: published.output!.id,
    accountsRevision: count,
  };
  const stale = join(base, "stale-accounts");
  await expect(
    exportProject(owner, stale, { ...options, photoAccounts: true, expected }),
  ).rejects.toThrow(/notas cambiaron/);
  expect(existsSync(stale)).toBe(false);
  const ordinary = join(base, "credits-only");
  await exportProject(owner, ordinary, { ...options, contributions: true });
  expect(readFileSync(join(ordinary, "project.json"), "utf8")).not.toMatch(
    /photoAccounts|barca|Inés|Mateo/,
  );
  const dir = join(base, "explicit-accounts");
  await exportProject(owner, dir, {
    ...options,
    photoAccounts: true,
    originals: true,
    expected: { ...expected, accountsRevision: notes.revision },
  });
  const manifestText = readFileSync(join(dir, "project.json"), "utf8");
  const m = readManifest(JSON.parse(manifestText));
  expect(m.photoAccounts).toEqual(records);
  expect(m.contributions).toBeUndefined();
  expect(m.originals).toEqual([sourceHash + ".jpg"]);
  expect(readdirSync(join(dir, "originals"))).toHaveLength(1);
  expect(manifestText).not.toContain(ana.withdrawal.key);
  expect(manifestText).not.toContain(teo.withdrawal.key);
  for (const bad of [
    { ...m, familyLocal: undefined },
    { ...m, photoAccounts: [records[0], records[0]] },
    { ...m, photoAccounts: [{ ...records[0], sourceHash: "1".repeat(64) }] },
    { ...m, photoAccounts: [{ ...records[0], withdrawn: true }] },
  ])
    expect(() => readManifest(bad)).toThrow();
  expect(await verifyProject(dir)).toMatchObject({
    photoAccounts: { active: 2, withdrawn: 0 },
  });
  const fork = await duplicateProject(
    dir,
    createHash("sha256").update(manifestText).digest("hex"),
  );
  expect(getFamilyNotes(fork).photoAccounts).toEqual(records);
  expect(getYearNotes(fork).contributions).toEqual([]);
  expect(
    readFileSync(
      join(inputs, "Fuentes recuperadas " + fork, familyMarker),
      "utf8",
    ),
  ).not.toMatch(/barca|Inés|Mateo/);
  submit(fork, teo.withdrawal);
  expect(getFamilyNotes(owner).photoAccounts).toEqual(records);
  expect(getFamilyNotes(fork).photoAccounts).toEqual([
    records[0],
    { sourceHash, id: teo.account.id, withdrawn: true },
  ]);

  const duringCopy = join(base, "changed-during-copy");
  let changed = false;
  await expect(
    exportProject(owner, duringCopy, {
      ...options,
      photoAccounts: true,
      expected: { ...expected, accountsRevision: notes.revision },
      progress: () => {
        if (!changed) {
          changed = true;
          submit(owner, ana.withdrawal);
        }
      },
    }),
  ).rejects.toThrow(/notas cambiaron/i);
  expect(existsSync(duringCopy)).toBe(false);
  const remaining = [
    { sourceHash, id: ana.account.id, withdrawn: true },
    records[1],
  ];
  expect(getFamilyNotes(owner).photoAccounts).toEqual(remaining);
  expect(submit(owner, ana.withdrawal)).toBe(getYearNotes(owner).revision);
  expect(() => submit(owner, ana.account)).toThrow(/se retiró/);
  const compact = join(base, "one-account");
  const summary = execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "scripts/archive.ts",
      "export",
      owner,
      compact,
      "--include-photo-accounts",
    ],
    { encoding: "utf8" },
  );
  expect(summary).toContain("1 relato de foto · 1 retirada");
  expect(summary).not.toMatch(/Inés|Mateo|barca/);
  const compactJson = readFileSync(join(compact, "project.json"), "utf8");
  expect(compactJson).not.toContain(ana.account.author);
  expect(compactJson).not.toContain(ana.account.text);
  const fresh = join(base, "offline-recovery");
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/archive.ts", "restore", compact, fresh],
    { encoding: "utf8" },
  );
  expect(
    readStore(
      join(fresh, "workspace"),
      (sql) => readRow(owner, sql).state.photoAccounts,
    ),
  ).toEqual(remaining);
  expect(
    readFileSync(join(fresh, "workspace", owner, "manifest.json"), "utf8"),
  ).not.toContain("barca");
  expect(
    readFileSync(
      join(fresh, "imports", "Fuentes recuperadas", familyMarker),
      "utf8",
    ),
  ).not.toContain("barca");
  expect(getYearNotes(owner).contributions).toEqual([
    { sourceHash, credit: rights.credit, context: "" },
  ]);
});

test.each(["cancelled reimport", "historical edits-only restore"] as const)(
  "withdraws an account after %s without affecting the other narrator",
  async (scenario) => {
    const { randomUUID } = await import("node:crypto");
    const { photoAccountPermission } = await import("../src/photo-accounts");
    const { getFamilyNotes, getYearNotes, editYears } =
      await import("../src/server/functions/years.server");
    const { exportProject } = await import("../src/server/archive/export");
    const { duplicateProject } = await import("../src/server/archive/restore");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { hash } = await import("../src/server/editorial/bounds");
    const nextPhoto = join(base, scenario + ".png");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=teal:s=96x64",
      "-frames:v",
      "1",
      "-threads",
      "1",
      nextPhoto,
    ]);
    const otherFile = new File([readFileSync(nextPhoto)], "segunda.png");
    const other = await describe(otherFile, "Archivo", "");
    const response = await copy([photo, otherFile], json([first, other]));
    const { folderId } = await response.json();
    const tone = scenario + ".wav";
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=250:d=4",
      join(inputs, tone),
    ]);
    const owner = db.command({
      action: "create",
      commandId: randomUUID(),
      name: scenario,
      folderId,
      familySelection: [first.sourceHash],
      musicId: hash(tone),
      targetFrames: 90,
      photos: true,
    }).projectId;
    await processJob(db.claim(owner)!);
    expect(db.get(owner).catalog!.clips.map((c) => c.sourceHash)).toEqual([
      first.sourceHash,
    ]);
    const sourceHash = first.sourceHash;
    const narrators = ["Lola", "Teo"].map((author, i) => {
      const key = randomUUID();
      const id = createHash("sha256").update(key).digest("hex");
      const account = {
        sourceHash,
        id,
        permission: photoAccountPermission,
        author,
        text: i ? "Ya habíamos llegado." : "Aún estábamos de camino.",
      };
      editYears({
        projectId: owner,
        expectedRevision: getYearNotes(owner).revision,
        action: {
          kind: "photo-slip",
          slip: {
            format: "heirloom-photo-account",
            version: 1,
            projectId: owner,
            ...account,
          },
        },
      });
      return { key, account };
    });
    const [firstNarrator, otherNarrator] = narrators;
    const options = {
      work,
      inputs,
      originals: false,
      transcripts: false,
      photoAccounts: true,
    };
    const backup = join(base, scenario + "-backup");
    db.command({
      action: "ingest",
      commandId: randomUUID(),
      projectId: owner,
      expectedRevision: 1,
    });
    let target = owner;
    if (scenario === "cancelled reimport") {
      const queued = db.get(owner);
      db.command({
        action: "cancel",
        commandId: randomUUID(),
        projectId: owner,
        expectedRevision: queued.revision,
        runId: queued.run.id,
      });
      expect(db.get(owner).catalog).toBeUndefined();
    } else {
      const rebuild = db.claim(owner)!;
      // A supported archive with two genuine rendered editions. The controlled
      // second selection uses a different accepted original from the same batch.
      rebuild.familyFiles = [other.sourceHash + ".png"];
      await processJob(rebuild);
      expect(db.get(owner).catalog!.clips.map((c) => c.sourceHash)).toEqual([
        other.sourceHash,
      ]);
      await exportProject(owner, backup, options);
      const manifest = readFileSync(join(backup, "project.json"), "utf8");
      const parsed = JSON.parse(manifest);
      expect(parsed.revisions).toHaveLength(2);
      expect(parsed.originals).toBeNull();
      expect(parsed.photoAccounts).toEqual(narrators.map((n) => n.account));
      target = await duplicateProject(
        backup,
        createHash("sha256").update(manifest).digest("hex"),
      );
    }
    expect(getFamilyNotes(target).photoAccounts).toEqual(
      narrators.map((n) => n.account),
    );
    const revision = getYearNotes(target).revision;
    expect(() =>
      editYears({
        projectId: target,
        expectedRevision: revision,
        action: {
          kind: "photo-slip",
          slip: {
            format: "heirloom-photo-account",
            version: 1,
            projectId: target,
            ...firstNarrator.account,
            id: hash("new-words"),
          },
        },
      }),
    ).toThrow(/otra foto/);
    const removal =
      scenario === "cancelled reimport"
        ? {
            kind: "withdraw-photo-account",
            sourceHash,
            id: firstNarrator.account.id,
          }
        : {
            kind: "photo-slip",
            slip: {
              format: "heirloom-photo-withdrawal",
              version: 1,
              sourceHash,
              key: firstNarrator.key,
            },
          };
    expect(() =>
      editYears({
        projectId: target,
        expectedRevision: revision - 1,
        action: removal,
      }),
    ).toThrow(/otra pestaña/);
    expect(() =>
      editYears({
        projectId: target,
        expectedRevision: revision,
        action: {
          kind: "withdraw-photo-account",
          id: firstNarrator.account.id,
          sourceHash: other.sourceHash,
        },
      }),
    ).toThrow(/no corresponde/);
    editYears({
      projectId: target,
      expectedRevision: revision,
      action: removal,
    });
    const expected = [
      { sourceHash, id: firstNarrator.account.id, withdrawn: true },
      otherNarrator.account,
    ];
    expect(getFamilyNotes(target).photoAccounts).toEqual(expected);
    if (scenario === "cancelled reimport") {
      const cancelled = db.get(owner);
      db.command({
        action: "retry",
        commandId: randomUUID(),
        projectId: owner,
        expectedRevision: cancelled.revision,
        runId: cancelled.run.id,
      });
      await processJob(db.claim(owner)!);
    }
    const finalBackup = join(base, scenario + "-after-withdrawal");
    const published = db.get(target);
    await exportProject(target, finalBackup, {
      ...options,
      expected: {
        revision: published.revision,
        outputId: published.output!.id,
        accountsRevision: getYearNotes(target).revision,
      },
    });
    const serialized = readFileSync(join(finalBackup, "project.json"), "utf8");
    expect(JSON.parse(serialized).photoAccounts).toEqual(expected);
    expect(serialized).not.toContain(firstNarrator.account.text);
  },
);
