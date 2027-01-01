import { test, expect, vi } from "vitest";
import { fixture } from "./fixtures";
import { dirname, join } from "node:path";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { Effect } from "effect";

test("la revisión conserva su música y se exporta aunque se retire la carpeta original", async () => {
  const env = fixture();
  vi.stubEnv("WORKSPACE_ROOT", env.WORKSPACE_ROOT);
  vi.stubEnv("IMPORT_ROOT", env.IMPORT_ROOT);
  try {
    const { command, claim, sources, get, artifact } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      commandId: "first",
      name: "El parque",
      folderId: folders[0].id,
      musicId: music[0].id,
      targetFrames: 90,
    });
    async function run() {
      await processJob(claim(projectId)!);
      return get(projectId);
    }
    const first = await run();
    expect(first.run.status, first.run.error).toBe("succeeded");
    const base = { projectId, expectedRevision: 1 };
    const path = join(env.IMPORT_ROOT, music[0].label);
    writeFileSync(path, "otra pista distinta");
    renameSync(
      join(env.IMPORT_ROOT, "Prueba"),
      join(env.IMPORT_ROOT, "Archivado"),
    );
    command({ ...base, action: "qa", commandId: "check" });
    const checked = await run();
    expect(checked.run.status, checked.run.error).toBe("succeeded");
    expect(checked.grid).toEqual(first.grid);
    expect(checked.edl).toEqual(first.edl);
    expect(checked.output).toEqual(first.output);
    command({ ...base, action: "render", commandId: "export" });
    const rendered = await run();
    expect(rendered.run.status, rendered.run.error).toBe("succeeded");
    expect(rendered.output?.id).toBe(first.output!.id);
    expect(rendered.output?.receipt?.final.sha256).toBe(
      first.output!.receipt!.final.sha256,
    );
    rmSync(artifact(first, first.grid!.musicHash));
    command({ ...base, action: "render", commandId: "broken" });
    const failed = await run();
    expect(failed.run.error).toMatch(/pista guardada cambió/);
    expect(failed.output).toEqual(rendered.output);
  } finally {
    vi.unstubAllEnvs();
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
}, 120000);

test("el audio principal del MOV se oye en el proxy y en la película", async () => {
  const root = mkdtempSync(join(tmpdir(), "heirloom-default-audio-"));
  const imports = join(root, "inputs");
  const album = join(imports, "Familia");
  mkdirSync(album, { recursive: true });
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(root, "work"));
  vi.stubEnv("IMPORT_ROOT", imports);
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  try {
    const ffmpeg = (args: string[]) =>
      execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
        "-nostdin",
        "-v",
        "error",
        ...args,
      ]);
    const path = join(album, "Dos grabaciones.mov");
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=320x180:r=25:d=2.2",
      "-itsoffset",
      "0.12",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=32000:duration=2.2",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=990:sample_rate=48000:duration=2.2",
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-map",
      "2:a:0",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-pix_fmt",
      "yuv420p",
      "-c:a:0",
      "pcm_s16le",
      "-disposition:a:0",
      "default",
      "-c:a:1",
      "aac",
      "-disposition:a:1",
      "0",
      path,
    ]);
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=227:sample_rate=48000:duration=3",
      join(imports, "Tono de fondo.wav"),
    ]);
    const { fingerprint, MediaProbeLive } =
      await import("../src/server/media/ingest");
    const { hash } = await import("../src/server/editorial/bounds");
    const { MediaProbe } = await import("../src/server/effect/services");
    const original = await fingerprint(path);
    const db = await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = db.sources();
    const { projectId } = db.command({
      action: "create",
      commandId: "importar",
      name: "Grabación principal",
      folderId: folders[0].id,
      musicId: music[0].id,
      targetFrames: 45,
    });
    // A job interrupted before catalog publication can leave a legacy cache.
    const legacyId = hash([original, "norm-v1"]);
    const prepared = db.get(projectId);
    const temporary = join(root, "legacy-ingest");
    mkdirSync(db.artifact(prepared, ""), { recursive: true });
    mkdirSync(temporary);
    const legacy = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* MediaProbe).ingest("Dos grabaciones.mov");
      }).pipe(
        Effect.provide(
          MediaProbeLive(
            {
              ...prepared,
              catalog: {
                version: 1,
                projectId,
                fps: 30,
                targetFrames: 45,
                clips: [
                  {
                    clipId: legacyId,
                    sourceHash: original,
                    frames: 66,
                    hasAudio: true,
                    keyframeIds: ["1", "2", "3"],
                    proxyId: legacyId + "-2.mp4",
                    description: "Dos grabaciones.mov",
                    transcript: null,
                    voice: null,
                    laughter: null,
                    emotionScore: null,
                    visualQuality: null,
                  },
                ],
              },
            },
            album,
            temporary,
          ),
        ),
      ),
    );
    expect(legacy.audioStream).toBe(2);
    const oldWav = db.artifact(prepared, legacy.wavId!);
    const oldWavHash = await fingerprint(oldWav);
    async function run() {
      await processJob(db.claim(projectId)!);
      const project = db.get(projectId);
      expect(project.run.status, project.run.error).toBe("succeeded");
      return project;
    }
    const first = await run();
    const clip = first.catalog!.clips[0];
    db.command({
      action: "save",
      commandId: "conservar-sonido",
      projectId,
      expectedRevision: first.revision,
      draft: {
        acts: first.edl!.acts.map((act) =>
          act.map(({ clipId, inFrame, outFrame }) => ({
            clipId,
            inFrame,
            outFrame,
            keepOriginalAudio: true,
            muteMusic: true,
          })),
        ),
      },
    });
    const rendered = await run();
    expect(rendered.output?.receipt?.final.passed).toBe(true);

    function frequency(file: string) {
      const pcm = ffmpeg([
        "-i",
        file,
        "-map",
        "0:a:0",
        "-ss",
        "0.25",
        "-t",
        "0.5",
        "-ar",
        "48000",
        "-ac",
        "1",
        "-f",
        "s16le",
        "pipe:1",
      ]);
      const crossings: number[] = [];
      for (let start = 2; start < pcm.length; start += 2) {
        if (pcm.readInt16LE(start - 2) <= 0 && pcm.readInt16LE(start) > 0)
          crossings.push(start / 2);
      }
      return Math.round(
        ((crossings.length - 1) * 48000) / (crossings.at(-1)! - crossings[0]),
      );
    }
    expect({
      stream: first.evidence?.[clip.clipId].audioStream,
      offset: first.evidence?.[clip.clipId].audioOffsetSamples,
      wavHz: frequency(db.artifact(first, clip.clipId + ".wav")),
      proxyHz: frequency(db.mediaFile(first, clip.proxyId)!),
      filmHz: frequency(db.mediaFile(rendered, rendered.output!.id)!),
    }).toEqual({
      stream: 1,
      offset: 5760,
      wavHz: 440,
      proxyHz: 440,
      filmHz: 440,
    });
    expect(clip.clipId).not.toBe(legacyId);
    expect(frequency(oldWav)).toBe(990);
    expect(await fingerprint(oldWav)).toBe(oldWavHash);
    // An explicit refresh before the first usable cut must keep the
    // microphone that was already heard on an older import.
    const previous = db.command({
      action: "create",
      commandId: "legacy-refresh",
      name: "Anterior",
      folderId: folders[0].id,
      musicId: music[0].id,
      targetFrames: 45,
      mode: "fixture",
    });
    const old = db.claim(previous.projectId)!;
    old.catalog = {
      ...first.catalog!,
      projectId: old.id,
      clips: [
        {
          ...clip,
          clipId: legacyId,
          proxyId: legacy.proxyId,
          keyframeIds: legacy.keyframeIds,
        },
      ],
    };
    old.run.error = "No llegó la primera propuesta.";
    expect(db.update(old, "failed")).toBe(true);
    db.command({
      action: "index",
      commandId: "actualizar-anterior",
      projectId: old.id,
      expectedRevision: 1,
    });
    await processJob(db.claim(old.id)!);
    const refreshed = db.get(old.id);
    expect(refreshed.catalog?.clips[0].clipId, refreshed.run.error).toBe(
      legacyId,
    );
    expect(refreshed.evidence?.[legacyId].audioStream).toBe(2);
    expect(frequency(db.artifact(refreshed, legacyId + ".wav"))).toBe(990);
    expect(await fingerprint(path)).toBe(original);
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
}, 120000);

test("upright visible colors reach the album, discovery samples and picture master", async () => {
  const root = mkdtempSync(join(tmpdir(), "heirloom-still-"));
  const album = join(root, "inputs", "album");
  const temp = join(root, "tmp");
  mkdirSync(album, { recursive: true });
  mkdirSync(temp);
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(root, "work"));
  vi.stubEnv("IMPORT_ROOT", dirname(album));
  try {
    const { colorGrid } = await import("./still-grid");
    const { fingerprint, MediaProbeLive } =
      await import("../src/server/media/ingest");
    const { MediaProbe } = await import("../src/server/effect/services");
    const { artifact } = await import("../src/server/jobs/db");
    const p = {
      id: crypto.randomUUID(),
    } as import("../src/schemas/commands").Project;
    mkdirSync(artifact(p, ""), { recursive: true });
    const live = MediaProbeLive(p, album, temp);
    for (const [rotation, opacity, portrait, x, y, color] of [
      [6, 255, true, 790, 180, [255, 165, 0]],
      [1, 0, false, 420, 180, [0, 0, 0]],
      [2, 128, false, 1500, 180, [128, 0, 0]],
    ] as const) {
      const name = "corner-" + rotation + ".png";
      writeFileSync(join(album, name), colorGrid(rotation, opacity));
      const digest = await fingerprint(join(album, name));
      const selected = await Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* MediaProbe).ingest(name);
        }).pipe(Effect.provide(live)),
      );
      if (rotation === 6) {
        // Repairing a missing still in an old edition must not replace its
        // previews underneath the prepared movies and cached renders.
        const { hash } = await import("../src/server/editorial/bounds");
        const id = hash([digest, "norm-v1"]);
        const legacy = artifact(p, id + ".mov");
        const later = artifact(p, id + "-hold.mov");
        writeFileSync(legacy, "approved");
        writeFileSync(later, "longer");
        const saved: typeof p = {
          ...p,
          catalog: {
            version: 1 as const,
            projectId: p.id,
            fps: 30 as const,
            targetFrames: 90,
            clips: [
              {
                clipId: id,
                sourceHash: digest,
                frames: 120,
                hasAudio: false,
                photo: true,
                proxyId: id + "-6.mp4",
                keyframeIds: [
                  id + "-6-1.jpg",
                  id + "-6-2.jpg",
                  id + "-6-3.jpg",
                ],
                description: name,
                transcript: null,
                voice: null,
                laughter: null,
                emotionScore: null,
                visualQuality: null,
              },
            ],
          },
        };
        const before = await fingerprint(legacy);
        const hold = await fingerprint(later);
        const repair = Effect.gen(function* () {
          return yield* (yield* MediaProbe).ingest(name);
        }).pipe(Effect.provide(MediaProbeLive(saved, album, temp)));
        await expect(Effect.runPromise(repair)).rejects.toMatchObject({
          _tag: "StorageError",
          reason: expect.stringMatching(/nuevo proyecto/),
        });
        expect(existsSync(artifact(p, id + "-still.mkv"))).toBe(false);
        expect(existsSync(artifact(p, id + "-6.mp4"))).toBe(false);
        expect(await fingerprint(legacy)).toBe(before);
        expect(await fingerprint(later)).toBe(hold);
        expect(selected.clipId).not.toBe(id);
      }
      expect.soft(selected.vertical, name).toBe(portrait);
      expect(await fingerprint(join(album, name))).toBe(digest);
      const pixels = Buffer.from(selected.photoRgb!, "base64");
      const first = rotation === 2 ? 31 * 3 : 0;
      const near = (rgb: Buffer, label: string) =>
        color.forEach((v, i) =>
          expect
            .soft(Math.abs(v - rgb[i]), name + " " + label + " channel " + i)
            .toBeLessThan(14),
        );
      near(pixels.subarray(first, first + 3), "search");
      for (const path of [
        selected.clipId + "-still.mkv",
        selected.proxyId,
        selected.keyframeIds[0],
      ]) {
        const sample = execFileSync("ffmpeg", [
          "-v",
          "error",
          "-i",
          artifact(p, path),
          "-frames:v",
          "1",
          "-vf",
          `format=rgb24,crop=1:1:iw*${x}/1920:ih*${y}/1080`,
          "-threads",
          "1",
          "-f",
          "rawvideo",
          "pipe:1",
        ]);
        near(sample, path.split("-").slice(1).join("-"));
      }
    }
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});
