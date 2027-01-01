import { colorGrid } from "./still-grid";
import { afterAll, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseManifest } from "../src/server/archive/format";

const base = mkdtempSync(join(tmpdir(), "heirloom-voice-"));
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});
function ff(...args: string[]) {
  return execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-filter_threads",
      "1",
      "-threads",
      "1",
      ...args,
    ],
    { maxBuffer: 16 * 1024 * 1024 },
  );
}
test("the owner can carry a locally credited, uninterrupted photo story into a separate library", async () => {
  const work = join(base, "work"),
    inputs = join(base, "imports");
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  const db = await import("../src/server/jobs/db");
  const { receive } = await import("../src/server/functions/import.server");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { exportProject } = await import("../src/server/archive/export");
  const shortAudio = join(base, "original.wav");
  ff(
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.2*sin(2*PI*(210*t+25*t*t)):s=48000:d=6.041",
    "-ac",
    "2",
    shortAudio,
  );
  const body = new FormData();
  body.set("memo", new File([readFileSync(shortAudio)], "voz.wav"));
  body.set("name", "El álbum");
  body.set("credit", "La narradora");
  body.set("commandId", crypto.randomUUID());
  for (const color of ["red", "lime", "blue"]) {
    const path = join(base, color + (color === "red" ? ".jpg" : ".png"));
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=" +
        color +
        ":s=162x90" +
        (color === "lime" ? ",drawbox=108:60:54:30:red:t=fill" : ""),
      "-frames:v",
      "1",
      "-threads",
      "1",
      path,
    );
    if (color === "red") {
      // A large legal metadata segment moves the first image scan beyond
      // FFprobe's initial sniff, as with the museum JPEGs and many cameras.
      const bytes = readFileSync(path);
      const picture = Buffer.concat([
        bytes.subarray(0, 2),
        Buffer.from([0xff, 0xfe, 0x10, 0x02]),
        Buffer.alloc(4096, 0x61),
        bytes.subarray(2),
      ]);
      body.append("photo", new File([picture], "con datos.jpg"));
    } else {
      body.append("photo", new File([readFileSync(path)], color + ".png"));
    }
  }
  const post = (extra: Record<string, string> = {}) =>
    receive(
      new Request("http://127.0.0.1:38881/api/import", {
        method: "POST",
        body,
        headers: {
          "x-heirloom-import": "1",
          "x-heirloom-voice-note": "1",
          ...extra,
        },
      }),
    );
  expect((await post()).status).toBe(400);
  body.set("permission", "local-voice-v1");
  expect((await post({ origin: "https://foreign.invalid" })).status).toBe(403);
  expect(readdirSync(inputs)).toEqual([]);
  const encoded = join(base, "intact.m4a");
  ff("-i", shortAudio, "-c:a", "aac", "-movflags", "+faststart", encoded);
  const damaged = readFileSync(encoded);
  damaged.fill(
    0,
    Math.floor(damaged.length / 4),
    Math.floor(damaged.length / 2),
  );
  body.set("memo", new File([damaged], "damaged.m4a"));
  expect((await post()).status).toBe(400);
  expect(readdirSync(inputs)).toEqual([]);
  const gap = join(base, "gap.m4a");
  ff("-i", shortAudio, "-af", "aselect='not(between(t,2,3))'", gap);
  body.set("memo", new File([readFileSync(gap)], "gap.m4a"));
  expect((await post()).status).toBe(400);
  expect(readdirSync(inputs)).toEqual([]);
  const tooShort = join(base, "short.wav");
  ff("-i", shortAudio, "-t", "5.97", tooShort);
  body.set("memo", new File([readFileSync(tooShort)], "short.wav"));
  expect((await post()).status).toBe(400);
  const silent = join(base, "silent.wav");
  ff("-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono", "-t", "7", silent);
  body.set("memo", new File([readFileSync(silent)], "silent.wav"));
  expect(await (await post()).text()).toMatch(/silencio/);
  const multi = join(base, "multiple.m4a");
  ff("-i", shortAudio, "-map", "0:a", "-map", "0:a", "-c:a", "aac", multi);
  body.set("memo", new File([readFileSync(multi)], "multiple.m4a"));
  expect(await (await post()).text()).toMatch(/una sola pista/);
  for (const [codec, ext] of [
    ["aac", "m4a"],
    ["alac", "m4a"],
    ["libmp3lame", "mp3"],
  ]) {
    const path = join(base, codec + "." + ext);
    ff("-i", shortAudio, "-c:a", codec, path);
    body.set("memo", new File([readFileSync(path)], "memo." + ext));
    body.set("commandId", crypto.randomUUID());
    const valid = await post();
    expect(valid.status, codec).toBe(200);
    expect(db.get((await valid.json()).projectId).targetFrames).toBe(182);
  }
  // Prepared movie and raw album thumbnails must agree with the reviewed
  // corner. Protect against disclosing a hidden transparent area.
  const oldPhotos = body.getAll("photo");
  for (const notes of [8192, 511]) {
    body.delete("photo");
    for (const [tag, alpha] of [
      [6, 255],
      [1, 0],
      [2, 128],
    ]) {
      body.append(
        "photo",
        new File([colorGrid(tag, alpha, tag === 6 ? notes : 0)], "test.png"),
      );
    }
    body.set("commandId", crypto.randomUUID());
    body.set("detail", JSON.stringify({ photo: 1, cell: 0 }));
    body.set("reviewFrames", "182");
    const visible = await post();
    if (notes === 8192) {
      expect(visible.status).toBe(400);
      expect(await visible.text()).toMatch(/orientación/);
      continue;
    }
    expect(visible.status, await visible.clone().text()).toBe(200);
    const story = db.get((await visible.json()).projectId);
    const corner = ff(
      "-i",
      join(
        db.sourceDirectory(story),
        story.voiceNote!.detail!.sourceHash + ".png",
      ),
      "-frames:v",
      "1",
      "-vf",
      "format=rgb24,crop=1:1:960:540",
      "-f",
      "rawvideo",
      "pipe:1",
    );
    expect([...corner]).toEqual([255, 165, 0]);
    body.delete("detail");
    body.delete("reviewFrames");
    // Sample the same corner in the decoded distribution file. The
    // center is the enlarged orange tile, then the hidden red is black.
    await processJob(db.claim(story.id)!);
    const prepared = db.get(story.id);
    expect(prepared.run.status, prepared.run.error).toBe("succeeded");
    const exportFile = db.artifact(prepared, prepared.output!.id);
    for (const [at, x, y, color] of [
      [1, 960, 540, [255, 165, 0]],
      [3, 420, 180, [0, 0, 0]],
      [5, 1500, 180, [128, 0, 0]],
    ] as const) {
      const rgb = ff(
        "-ss",
        String(at),
        "-i",
        exportFile,
        "-frames:v",
        "1",
        "-vf",
        `format=rgb24,crop=1:1:${x}:${y}`,
        "-f",
        "rawvideo",
        "pipe:1",
      );
      for (const [i, v] of color.entries())
        expect(Math.abs(rgb[i] - v), "delivery at " + at + "s").toBeLessThan(
          18,
        );
    }
    const upright = join(
      db.sourceDirectory(story),
      story.familyFiles!.find((f) => f.endsWith(".mov"))!,
    );
    for (const [at, x, y, expected] of [
      [1, 790, 180, [255, 165, 0]],
      [3, 420, 180, [0, 0, 0]],
      [5, 1500, 180, [128, 0, 0]],
    ] as const) {
      const sample = ff(
        "-ss",
        String(at),
        "-i",
        upright,
        "-frames:v",
        "1",
        "-vf",
        `format=rgb24,crop=1:1:${x}:${y}`,
        "-f",
        "rawvideo",
        "pipe:1",
      );
      for (const [i, component] of expected.entries())
        expect(Math.abs(sample[i] - component)).toBeLessThan(14);
    }
  }
  body.delete("photo");
  for (const f of oldPhotos) body.append("photo", f);
  const audio = join(base, "relato.wav");
  ff(
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.2*sin(2*PI*(210*t+25*t*t)):s=48000:d=9.041",
    "-ac",
    "2",
    audio,
  );
  const cutsAt = [70, 201];
  body.set("memo", new File([readFileSync(audio)], "voz.wav"));
  body.set("commandId", crypto.randomUUID());
  const beforeInvalid = readdirSync(inputs).sort();
  body.set("reviewFrames", "275");
  const changedLength = await post();
  expect(changedLength.status).toBe(409);
  expect(await changedLength.json()).toEqual({ reviewFrames: 272 });
  expect(readdirSync(inputs).sort()).toEqual(beforeInvalid);
  // The last mark was valid at the duration seen in the browser.
  body.set("cuts", "[70,213]");
  const shortTail = await post();
  expect(shortTail.status).toBe(409);
  expect(await shortTail.json()).toEqual({ reviewFrames: 272 });
  body.set("cuts", "[70,238]");
  expect((await post()).status).toBe(400);
  body.delete("reviewFrames");
  for (const cuts of [
    "broken",
    "[]",
    "null",
    "[70]",
    "[70,213]",
    "[70.5,201]",
  ]) {
    body.set("cuts", cuts);
    const invalid = await post();
    expect(invalid.status, cuts).toBe(400);
    expect(await invalid.text()).toMatch(/cambios de foto/);
  }
  expect(readdirSync(inputs).sort()).toEqual(beforeInvalid);
  body.set("reviewFrames", "275");
  body.set("cuts", JSON.stringify(cutsAt));
  // The cue at 201 is valid in both lengths. The center of the last
  // photograph moved. It still needs a fresh listen.
  body.set("detail", JSON.stringify({ photo: 3, cell: 7 }));
  expect((await post()).status).toBe(409);
  for (const bad of [
    "null",
    "broken",
    '{"photo":4,"cell":8}',
    '{"photo":2,"cell":9}',
    '{"photo":1,"cell":4,"sourceHash":"unexpected"}',
  ]) {
    body.set("detail", bad);
    expect((await post()).status, bad).toBe(400);
  }
  body.set("detail", JSON.stringify({ photo: 2, cell: 8 }));
  body.delete("reviewFrames");
  expect((await post()).status).toBe(400);
  expect(readdirSync(inputs).sort()).toEqual(beforeInvalid);
  body.set("reviewFrames", "275");
  // Check the published batch while its private upload directory still
  // exists. Later cleanup must not change ctime during another tab's read.
  const publish = await import("../src/server/family/publish");
  const publishBatch = publish.publishFamily;
  const links: number[][] = [];
  const spy = vi
    .spyOn(publish, "publishFamily")
    .mockImplementation(async (...args) => {
      const label = await publishBatch(...args);
      const dir = join(inputs, label);
      links.push(
        readdirSync(dir).map((name) => statSync(join(dir, name)).nlink),
      );
      return label;
    });
  const [result, concurrent] = await Promise.all([post(), post()]).finally(() =>
    spy.mockRestore(),
  );
  expect(links.length).toBeGreaterThan(0);
  expect(
    links.flat().every((n) => n === 1),
    JSON.stringify(links),
  ).toBe(true);
  expect(result.status, await result.clone().text()).toBe(200);
  const { projectId: id } = await result.json();
  expect(concurrent.status, await concurrent.clone().text()).toBe(200);
  expect((await concurrent.json()).projectId).toBe(id);
  expect((await (await post()).json()).projectId).toBe(id);
  const published = readdirSync(inputs).sort();
  body.set("detail", JSON.stringify({ photo: 2, cell: 0 }));
  expect((await post()).status).toBe(400);
  expect(readdirSync(inputs).sort()).toEqual(published);
  body.set("detail", JSON.stringify({ photo: 2, cell: 8 }));
  expect(db.sources().music.every((m) => !m.label.includes("voz"))).toBe(true);
  const raw = readFileSync(audio),
    digest = createHash("sha256").update(raw).digest("hex");
  expect(
    readFileSync(join(inputs, ".voice-originals", digest + ".wav")).equals(raw),
  ).toBe(true);
  await processJob(db.claim(id)!);
  const p = db.get(id);
  expect(p.run.status, p.run.error).toBe("succeeded");
  expect(p.familyLocal).toBe(true);
  expect(db.canSendAi(p)).toBe(false);
  expect(p.voiceNote?.cuts).toEqual(cutsAt);
  const detail = p.voiceNote!.detail!;
  expect(detail).toMatchObject({ photo: 2, cell: 8 });
  const derived = p.catalog!.clips.find(
    (c) => c.sourceHash === detail.sourceHash,
  )!;
  expect(derived.description).toBe("Detalle de la foto 2");
  expect(p.edl!.acts.flat().map((c) => c.cutawayPhotoId)).toEqual([
    undefined,
    derived.clipId,
    undefined,
  ]);
  const cuts = p.edl!.acts.flat();
  expect(cuts.map(({ inFrame, outFrame }) => ({ inFrame, outFrame }))).toEqual([
    { inFrame: 0, outFrame: 70 },
    { inFrame: 70, outFrame: 201 },
    { inFrame: 201, outFrame: 272 },
  ]);
  expect(
    cuts.every(
      (c) => c.keepOriginalAudio && c.muteMusic && c.clipId === cuts[0].clipId,
    ),
  ).toBe(true);
  expect(p.catalog!.clips.every((c) => c.transcript === null)).toBe(true);
  const dir = db.sourceDirectory(p);
  const prepared = join(
    dir,
    p.familyFiles!.find((n) => n.endsWith(".mov"))!,
  );
  const pcm = (source: string) =>
    ff(
      "-i",
      source,
      "-map",
      "0:a:0",
      "-ar",
      "48000",
      "-ac",
      "2",
      "-f",
      "s16le",
      "pipe:1",
    );
  expect(pcm(prepared).equals(pcm(audio))).toBe(true);
  const film = db.artifact(p, p.output!.id);
  const decoded = ff(
    "-i",
    film,
    "-vn",
    "-ar",
    "48000",
    "-ac",
    "1",
    "-f",
    "s16le",
    "pipe:1",
  );
  const original = ff(
    "-i",
    audio,
    "-ar",
    "48000",
    "-ac",
    "1",
    "-f",
    "s16le",
    "pipe:1",
  );
  // Align every 20 ms block against the source, including picture boundaries.
  for (
    let offset = 960;
    offset + 960 < original.length / 2 - 1440;
    offset += 960
  ) {
    let ab = 0,
      aa = 0,
      bb = 0;
    for (let i = offset; i < offset + 960; i++) {
      const a = original.readInt16LE(i * 2),
        b = decoded.readInt16LE(i * 2);
      ab += a * b;
      aa += a * a;
      bb += b * b;
    }
    expect(ab / Math.sqrt(aa * bb), "audio sample " + offset).toBeGreaterThan(
      0.97,
    );
  }
  const pixels = ff(
    "-i",
    film,
    "-vf",
    "scale=1:1",
    "-pix_fmt",
    "rgb24",
    "-threads",
    "1",
    "-f",
    "rawvideo",
    "pipe:1",
  );
  expect(pixels.length).toBe(272 * 3);
  for (const [i, cut] of cuts.entries())
    for (let n = cut.inFrame; n < cut.outFrame; n++) {
      const rgb = [...pixels.subarray(n * 3, n * 3 + 3)];
      expect(rgb.indexOf(Math.max(...rgb)), "frame " + n).toBe(
        n >= 103 && n < 168 ? 0 : i,
      );
    }
  const bundle = join(base, "bundle"),
    restored = join(base, "restored");
  await exportProject(id, bundle, {
    work,
    inputs,
    originals: true,
    transcripts: false,
    contributions: true,
  });
  const manifest = JSON.parse(
    readFileSync(join(bundle, "project.json"), "utf8"),
  );
  expect(
    manifest.contributions.some(
      (c: { credit: string }) => c.credit === "La narradora",
    ),
  ).toBe(true);
  const compact = join(base, "compact");
  await exportProject(id, compact, {
    work,
    inputs,
    originals: false,
    transcripts: false,
  });
  const compactManifest = JSON.parse(
    readFileSync(join(compact, "project.json"), "utf8"),
  );
  expect(compactManifest.voiceNote.cuts).toEqual(cutsAt);
  for (const source of [compactManifest, manifest]) {
    expect(source.voiceNote.detail).toEqual(detail);
    for (const bad of [
      { ...detail, photo: 4 },
      { ...detail, cell: -1 },
      { ...detail, sourceHash: "e".repeat(64) },
    ])
      expect(() =>
        parseManifest(
          JSON.stringify({
            ...source,
            voiceNote: { ...source.voiceNote, detail: bad },
          }),
        ),
      ).toThrow();
  }
  expect(manifest.voiceNote.cuts).toEqual(cutsAt);
  for (const cuts of [[70], [70, 213], [70.5, 201]]) {
    expect(() =>
      parseManifest(
        JSON.stringify({
          ...compactManifest,
          voiceNote: { ...compactManifest.voiceNote, cuts },
        }),
      ),
    ).toThrow();
  }
  expect(compactManifest.voiceNote.original).toBeUndefined();
  expect(compactManifest.contributions).toBeUndefined();
  expect(existsSync(join(compact, "originals"))).toBe(false);
  const { editYears, getYearNotes } =
    await import("../src/server/functions/years.server");
  const before = getYearNotes(id);
  const speaker = before.contributions.find(
    (c) => c.credit === "La narradora",
  )!;
  editYears({
    projectId: id,
    expectedRevision: before.revision,
    action: {
      kind: "clarify",
      sourceHash: speaker.sourceHash,
      text: "Corrección",
      credit: "Tía",
      reuseCredit: true,
      expectedFolderCredit: speaker.credit,
    },
  });
  expect(
    getYearNotes(id).contributions.find(
      (c) => c.sourceHash === speaker.sourceHash,
    )?.credit,
  ).toBe("Tía");
  body.set("commandId", crypto.randomUUID());
  const rereviewed = await post();
  expect(rereviewed.status).toBe(200);
  const rereviewedId = (await rereviewed.json()).projectId;
  await processJob(db.claim(rereviewedId)!);
  expect(
    getYearNotes(rereviewedId).contributions.find(
      (c) => c.sourceHash === speaker.sourceHash,
    )?.credit,
  ).toBe("La narradora");
  renameSync(inputs, join(base, "disconnected"));
  for (const [source, target] of [
    [bundle, restored],
    [compact, join(base, "restored-compact")],
  ]) {
    execFileSync(process.execPath, [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      'const {restoreProject}=await import("./src/server/archive/restore.ts");await restoreProject(process.argv[1],process.argv[2]);',
      source,
      target,
    ]);
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `const db = await import("./src/server/jobs/db.ts");
       const p = db.get(process.argv[1]);
       const still=p.catalog.clips.find(c=>c.clipId===p.edl.acts.flat()[1].cutawayPhotoId);
       if (!still || still.sourceHash!==p.voiceNote.detail.sourceHash || still.description!=="Detalle de la foto 2")
         throw Error("Missing photograph detail on restore");
       if (JSON.stringify(p.voiceNote.cuts) !== "[70,201]" || p.edl.acts.flat()[1].inFrame !== 70)
         throw Error("Lost reviewed changes on restore");`,
        id,
      ],
      {
        env: {
          ...process.env,
          WORKSPACE_ROOT: join(target, "workspace"),
          IMPORT_ROOT: join(target, "imports"),
        },
      },
    );
  }
  expect(
    readFileSync(join(bundle, "originals", digest + ".wav")).equals(raw),
  ).toBe(true);
  expect(
    readFileSync(
      join(
        restored,
        "workspace",
        id,
        "artifacts",
        "voice-original-" + digest + ".wav",
      ),
    ).equals(raw),
  ).toBe(true);
  const restoredMovie = join(
    restored,
    "workspace",
    id,
    "artifacts",
    p.output!.id,
  );
  expect(readFileSync(restoredMovie).equals(readFileSync(film))).toBe(true);
  renameSync(work, join(base, "offline-workspace"));
  // A separate process edits the restored timeline using only its own media.
  execFileSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `const db = await import("./src/server/jobs/db.ts");
       const {processJob} = await import("./src/server/effect/pipeline/run.ts");
       const p = db.get(process.argv[1]);
       db.command({
         action: "edit", commandId: "after-restore", projectId: p.id, expectedRevision: p.revision,
         cutId: p.edl.acts[0][0].cutId, change: {op: "shorten", frames: 3}
       });
       await processJob(db.claim(p.id));
       const q = db.get(p.id);
       if (q.run.status !== "succeeded" || q.output.revision !== 2) throw Error(q.run.error);`,
      id,
    ],
    {
      env: {
        ...process.env,
        WORKSPACE_ROOT: join(restored, "workspace"),
        IMPORT_ROOT: join(restored, "imports"),
      },
    },
  );
}, 180000);
