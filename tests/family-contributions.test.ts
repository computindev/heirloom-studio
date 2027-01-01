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
