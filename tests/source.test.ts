import { test, expect, vi } from "vitest";
import { fixture } from "./fixtures";
import { dirname, join } from "node:path";
import {
  existsSync,
  copyFileSync,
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
    // A second, valid microphone file can replace the auditioned one between
    // approval and export. Reject it even on a cache hit, without replacing
    // the film that the family has already watched.
    const wav = db.artifact(first, clip.clipId + ".wav");
    const { deliveryInputs } =
      await import("../src/server/media/delivery-inputs");
    const { confirm } = await deliveryInputs(
      rendered,
      [clip],
      rendered.grid!.musicHash,
      new AbortController().signal,
    );
    renameSync(wav, wav + ".saved");
    copyFileSync(oldWav, wav);
    expect(confirm).toThrow(/huella/);
    const again = (commandId: string) =>
      db.command({
        action: "render",
        commandId,
        projectId,
        expectedRevision: rendered.revision,
      });
    again("otro-microfono");
    await processJob(db.claim(projectId)!);
    const refused = db.get(projectId);
    expect(refused.run.status).toBe("failed");
    expect(refused.run.error).toContain("huella");
    expect(refused.output).toEqual(rendered.output);
    expect(frequency(db.mediaFile(refused, refused.output!.id)!)).toBe(440);
    renameSync(wav + ".saved", wav);
    again("microfono-restaurado");
    const heard = await run();
    expect(heard.run.reuse).toBe(true);
    expect(heard.output!.id).toBe(rendered.output!.id);
    expect(frequency(db.mediaFile(heard, heard.output!.id)!)).toBe(440);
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

test("archival silence stays local through edits, full and compact copies, and rejects every recorded source", async () => {
  const { readFileSync, readdirSync, copyFileSync, unlinkSync } =
    await import("node:fs");
  const { archivalSilence } = await import("../src/archival-silence");
  const root = mkdtempSync(join(tmpdir(), "archival-project-"));
  const inputs = join(root, "inputs"),
    work = join(root, "work");
  const album = join(inputs, "Archivo");
  mkdirSync(album, { recursive: true });
  vi.resetModules();
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  const network = vi.fn(() => {
    throw Error("Unexpected network call");
  });
  vi.stubGlobal("fetch", network);
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-filter_threads",
      "1",
      ...args,
    ]);
  try {
    const video = join(album, "A.mp4");
    ff(
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=128x72:r=30:d=2.3",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      video,
    );
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=c=orange:s=96x72",
      "-frames:v",
      "1",
      "-threads",
      "1",
      join(album, "B.png"),
    );
    const db = await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { exportProject } = await import("../src/server/archive/export");
    const { duplicateProject, verifyProject } =
      await import("../src/server/archive/restore");
    const { readManifest } = await import("../src/server/archive/format");
    const { sha256 } = await import("../src/server/archive/files");
    const { candidates, writeViewingCopy } = await import("../src/tv/library");
    const { verify } = await import("../src/server/render/ffmpeg");
    const { hash } = await import("../src/server/editorial/bounds");
    const { folders, music } = db.sources();
    expect(music.some((m) => m.id === archivalSilence)).toBe(false);
    const order = {
      action: "create",
      name: "Ventana",
      commandId: "archivo",
      folderId: folders[0].id,
      targetFrames: 59,
      musicId: archivalSilence,
      photos: true,
      mode: "manual",
    };
    for (const change of [
      { mode: "automatic", consent: true },
      { mode: "fixture" },
      { consent: true },
      { interpretDialogue: true },
    ])
      expect(() => db.command({ ...order, ...change })).toThrow(/manual/);
    expect(() => db.agentCommand(order)).toThrow(/Nuevo proyecto/);
    const { projectId } = db.command(order);
    async function run(id = projectId) {
      await processJob(db.claim(id)!);
      return db.get(id);
    }
    const first = await run();
    expect(first.run.status, first.run.error).toBe("succeeded");
    expect(first).toMatchObject({
      mode: "manual",
      localOnly: true,
      consent: false,
      protectVoices: false,
      grid: { method: "none", confidence: null, beats: [], onsets: [] },
      excluded: [],
      selectionSummary: { files: 2, distinct: 2, excluded: 0 },
      output: {
        frames: 59,
        receipt: {
          final: {
            passed: true,
            lufs: null,
            peakDbtp: null,
            archivalSilence: { digitalZero: true },
          },
        },
      },
    });
    const { invoke } = await import("../src/server/agent/headless");
    const status = await invoke(
      "project",
      { projectId },
      { write: false, labels: false, allowExternal: false, transcripts: false },
    );
    expect.soft(status).toMatchObject({
      ok: true,
      archivalSilence: true,
      output: {
        verified: true,
        archivalSilence: first.output!.receipt!.final.archivalSilence,
      },
    });
    const receipt = first.output!.receipt!;
    expect(receipt.mixId).not.toBe(
      hash([first.grid!.musicHash, first.edl!.acts]),
    );
    expect(first.edl!.acts.flat().some((c) => c.keepOriginalAudio)).toBe(false);
    const base = { projectId, expectedRevision: 1 };
    expect(() =>
      db.command({
        ...base,
        commandId: "musica",
        action: "music",
        musicId: music[0].id,
      }),
    ).toThrow(/silencio/);
    expect(() =>
      db.command({
        ...base,
        commandId: "sonido",
        action: "scene",
        cutId: first.edl!.acts.flat()[0].cutId,
        instruction: "con música",
      }),
    ).toThrow(/silencio/);
    const { askStudio } = await import("../src/server/agent/turn.server");
    const req = new Request("http://localhost:3000/chat", {
      method: "POST",
      headers: { origin: "http://localhost:3000" },
    });
    const turn = {
      ...base,
      expectedCatalogHash: first.edl!.catalogHash,
      context: [],
      shot: 1,
      message: "Añade música",
      remote: true,
      provider: "gemini",
      useAnalysisKey: false,
    };
    expect(await askStudio(req, turn)).toMatchObject({
      error: true,
      answer: expect.stringMatching(/solo funciona en local/),
    });
    db.command({ ...base, commandId: "otra-vez", action: "render" });
    expect((await run()).output?.receipt).toMatchObject({
      reuse: true,
      final: receipt.final,
    });
    // A silent project can extend the last photograph past its initial target.
    const { clean } = await import("../src/arrange");
    const acts = clean(first.edl!);
    const lastAct = acts.at(-1)!;
    const lastCut = lastAct.at(-1)!;
    lastAct[lastAct.length - 1] = {
      ...lastCut,
      outFrame: lastCut.outFrame + 12,
    };
    db.command({
      ...base,
      commandId: "alargar",
      action: "save",
      draft: { acts },
    });
    const edited = await run();
    expect(edited.run.status, edited.run.error).toBe("succeeded");
    expect(edited.output?.frames).toBe(71);
    expect(edited.grid?.musicHash).not.toBe(first.grid?.musicHash);
    expect(db.editVersions(projectId, 2).map((v) => v.revision)).toContain(1);
    expect(
      candidates()
        .filter((c) => c.project === projectId && !c.playbackOnly)
        .map((c) => c.revision)
        .sort(),
    ).toEqual([1, 2]);
    // TV remuxes must retain the exact 48 kHz endpoint across a fractional second.
    const tvFilm = candidates().find(
      (c) => c.project === projectId && c.revision === 1,
    )!;
    const tvWork = join(root, "tv");
    mkdirSync(tvWork);
    for (const quality of ["original", "light"] as const) {
      const copy = join(root, "view-" + quality);
      const exported = await writeViewingCopy(
        tvWork,
        { ...tvFilm, quality, cover: 0, chapters: [], subtitles: false },
        copy,
        new AbortController().signal,
        { kind: "screen", id: crypto.randomUUID(), notify() {} },
      );
      expect(exported.frames).toBe(59);
      const size =
        quality === "original"
          ? { width: 1920, height: 1080 }
          : { width: 1280, height: 720 };
      expect(
        await verify(join(copy, "film.mp4"), 59, undefined, {
          ...size,
          archivalSilence: true,
        }),
      ).toMatchObject({ passed: true, archivalSilence: { digitalZero: true } });
    }
    for (const originals of [false, true]) {
      const dest = join(root, originals ? "full" : "compact");
      await exportProject(projectId, dest, {
        work,
        inputs,
        originals,
        transcripts: false,
      });
      expect(await verifyProject(dest)).toMatchObject({ revisions: 2 });
      const path = join(dest, "project.json");
      const manifest = readManifest(JSON.parse(readFileSync(path, "utf8")));
      expect(
        manifest.revisions.every((r) => r.scoreId === archivalSilence),
      ).toBe(true);
      expect(() =>
        readManifest({ ...manifest, localOnly: undefined }),
      ).toThrow();
      const fork = await duplicateProject(dest, await sha256(path));
      const restored = db.get(fork);
      expect(restored).toMatchObject({
        musicId: archivalSilence,
        localOnly: true,
        mode: "manual",
        archive: { originals },
      });
      // Rebuild from the restored editing masters and the pinned bed, with no published picture to reuse.
      unlinkSync(db.artifact(restored, restored.output!.id));
      db.command({
        projectId: fork,
        expectedRevision: 2,
        commandId: "restaurada-" + fork,
        action: "render",
      });
      const rerendered = await run(fork);
      expect(rerendered.run.status, rerendered.run.error).toBe("succeeded");
      expect(rerendered.output!.receipt!).toMatchObject({
        reuse: false,
        final: { frames: 71, archivalSilence: { digitalZero: true } },
      });
      expect(rerendered.run.pictureReuse).toBe(false);
      expect(db.sources().music).toEqual(music);
      if (originals) {
        const library = join(root, "recovered");
        execFileSync(process.execPath, [
          "--import",
          "tsx",
          "scripts/archive.ts",
          "restore",
          dest,
          library,
        ]);
        expect(
          readdirSync(join(library, "imports")).some((name) =>
            name.endsWith(".wav"),
          ),
        ).toBe(false);
      }
    }
    const bad = join(album, "C.mov");
    const rejectedSelection = async (tag: string, action = "index") => {
      db.command({ projectId, expectedRevision: 2, commandId: tag, action });
      const failed = await run();
      expect(failed.run.status).toBe("failed");
      expect(failed.output).toEqual(edited.output);
      expect(failed.catalog).toEqual(edited.catalog);
      expect(failed.edl).toEqual(edited.edl);
      expect(failed.revision).toBe(2);
      return failed.run.error;
    };
    for (const [tag, audio] of [
      ["recorded", "sine=f=631:r=48000"],
      ["zero", "anullsrc=r=48000:cl=stereo"],
    ]) {
      ff(
        "-i",
        video,
        "-f",
        "lavfi",
        "-i",
        audio,
        "-t",
        "2.3",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        bad,
      );
      expect(await rejectedSelection(tag)).toMatch(/C.mov.*pista de audio/);
    }
    // An unknown MP4 audio sample entry remains a sound stream in the original.
    const bytes = readFileSync(bad);
    const entry = bytes.indexOf("mp4a");
    expect(entry).toBeGreaterThan(0);
    bytes.write("apac", entry);
    writeFileSync(bad, bytes);
    expect(await rejectedSelection("unsupported")).toMatch(
      /C.mov.*pista de audio/,
    );
    expect(await rejectedSelection("new-edit", "ingest")).toMatch(
      /C.mov.*pista de audio/,
    );
    writeFileSync(bad, "unreadable");
    expect(await rejectedSelection("unreadable")).toMatch(/C.mov.*comprobar/);
    unlinkSync(bad);
    const moving = join(album, "Movimiento.jpg");
    const jpeg = ff(
      "-i",
      join(album, "B.png"),
      "-frames:v",
      "1",
      "-threads",
      "1",
      "-pix_fmt",
      "yuvj420p",
      "-f",
      "mjpeg",
      "pipe:1",
    );
    const compound = join(root, "recorded.mp4");
    ff(
      "-i",
      video,
      "-f",
      "lavfi",
      "-i",
      "sine=f=631:r=48000:d=2",
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-c:v",
      "copy",
      "-c:a",
      "aac",
      compound,
    );
    for (const [n, attached] of [compound, video].entries()) {
      const movie = readFileSync(attached);
      const xmp = Buffer.from(
        'http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:GCamera="http://ns.google.com/photos/1.0/camera/" GCamera:MicroVideo="1" GCamera:MicroVideoOffset="' +
          movie.length +
          '"/></rdf:RDF></x:xmpmeta>',
      );
      const header = Buffer.from([255, 225, 0, 0]);
      header.writeUInt16BE(xmp.length + 2, 2);
      writeFileSync(
        moving,
        Buffer.concat([
          jpeg.subarray(0, 2),
          header,
          xmp,
          jpeg.subarray(2),
          movie,
        ]),
      );
      expect(await rejectedSelection("motion-" + n)).toMatch(
        /Movimiento.jpg.*vídeo/,
      );
    }
    unlinkSync(moving);
    const recording = join(album, "Archivo.m4a");
    ff(
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=stereo",
      "-t",
      "0.2",
      "-c:a",
      "aac",
      recording,
    );
    expect(() =>
      db.command({
        projectId,
        expectedRevision: 2,
        commandId: "audio-only",
        action: "index",
      }),
    ).toThrow(/grabación de audio/);
    unlinkSync(recording);
    const caf = join(album, "Archivo.caf");
    ff(
      "-f",
      "lavfi",
      "-i",
      "sine=f=844:r=48000:d=0.2",
      "-c:a",
      "pcm_s16le",
      caf,
    );
    expect(() =>
      db.command({
        projectId,
        expectedRevision: 2,
        commandId: "mac-audio",
        action: "index",
      }),
    ).toThrow(/grabación de audio/);
    unlinkSync(caf);
    db.command({
      projectId,
      expectedRevision: 2,
      commandId: "nuevas-fuentes",
      action: "ingest",
    });
    const refreshed = await run();
    expect(refreshed.run.status, refreshed.run.error).toBe("succeeded");
    expect(refreshed).toMatchObject({
      revision: 3,
      output: {
        revision: 3,
        receipt: { final: { archivalSilence: { digitalZero: true } } },
      },
    });
    // An uploaded zero WAV has ordinary soundtrack policy even if the bytes
    // are exactly the same as the private bed in the silent project.
    copyFileSync(
      db.artifact(first, first.grid!.musicHash),
      join(inputs, "Cero.wav"),
    );
    const own = db.sources().music.find((m) => m.label === "Cero.wav")!;
    const ordinary = db.command({
      ...order,
      commandId: "pista-propia",
      musicId: own.id,
    });
    const denied = await run(ordinary.projectId);
    expect(denied.run.error).toMatch(/silencio/);
    expect(denied.output).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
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

test("archival silence rejects known motion-photo markers across buffer boundaries", async () => {
  const { checkStill, motionPhotoNotice } =
    await import("../src/server/media/motion-photo");
  const root = mkdtempSync(join(tmpdir(), "heirloom-scan-"));
  const file = join(root, "study.jpg");
  const inspect = () => checkStill(file, new AbortController().signal);
  try {
    const prelude = Buffer.alloc(65531);
    const marker = Buffer.from([0, 0, 0, 28, ...Buffer.from("ftypisom")]);
    for (const payload of [
      marker,
      Buffer.from("MotionPhoto_Data"),
      Buffer.from("<GCamera:MotionPhoto>1</GCamera:MotionPhoto>"),
      Buffer.from('Camera:MotionPhoto="true"'),
    ]) {
      writeFileSync(file, Buffer.concat([prelude, payload]));
      await expect(inspect()).rejects.toThrow(motionPhotoNotice);
    }
    writeFileSync(
      file,
      Buffer.concat([prelude, Buffer.from('Camera:MotionPhoto="0"')]),
    );
    await expect(inspect()).resolves.toBeUndefined();
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("el inicio decodificado de Opus conserva el desfase real y las ediciones ya aprobadas", async () => {
  const root = mkdtempSync(join(tmpdir(), "heirloom-opus-"));
  const album = join(root, "inputs", "album");
  const temp = join(root, "tmp");
  mkdirSync(album, { recursive: true });
  mkdirSync(temp);
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(root, "work"));
  vi.stubEnv("IMPORT_ROOT", dirname(album));
  try {
    const { fingerprint, MediaProbeLive } =
      await import("../src/server/media/ingest");
    const { MediaProbe } = await import("../src/server/effect/services");
    const { artifact } = await import("../src/server/jobs/db");
    const { hash } = await import("../src/server/editorial/bounds");
    const p = {
      id: crypto.randomUUID(),
    } as import("../src/schemas/commands").Project;
    mkdirSync(artifact(p, ""), { recursive: true });
    function ingest(name: string, refreshAudio?: typeof p.refreshAudio) {
      return Effect.runPromise(
        Effect.gen(function* () {
          return yield* (yield* MediaProbe).ingest(name);
        }).pipe(
          Effect.provide(MediaProbeLive({ ...p, refreshAudio }, album, temp)),
        ),
      );
    }
    function stereo(file: string) {
      return execFileSync("ffmpeg", [
        "-v",
        "error",
        "-i",
        file,
        "-map",
        "0:a:0",
        "-ac",
        "2",
        "-ar",
        "48000",
        "-f",
        "s16le",
        "-",
      ]);
    }
    for (const delay of [0, 0.2, -0.188]) {
      const name = "sonido" + delay + ".webm";
      const path = join(album, name);
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=olive:s=160x90:r=30:d=2",
        "-itsoffset",
        String(delay),
        "-f",
        "lavfi",
        "-i",
        "anoisesrc=seed=33:r=48000:d=1.6",
        "-c:v",
        "libvpx-vp9",
        "-speed",
        "7",
        "-threads",
        "1",
        "-c:a",
        "libopus",
        path,
      ]);
      const source = await fingerprint(path);
      const original = stereo(path);
      const { streams, frames } = JSON.parse(
        execFileSync(
          "ffprobe",
          [
            "-v",
            "error",
            "-read_intervals",
            "%+#16",
            "-show_entries",
            "frame=media_type,pts_time:stream=start_time",
            "-of",
            "json",
            path,
          ],
          { encoding: "utf8" },
        ),
      );
      const audio = frames.find(
        (f: { media_type: string }) => f.media_type === "audio",
      );
      // WebM rounds time to milliseconds. Measure the rendered fixture, not
      // the nominal input delay or the packet start used by older FFmpeg.
      const expected = Math.round(
        (Number(audio.pts_time) - Number(streams[0].start_time)) * 48000,
      );
      expect(Math.abs(expected - delay * 48000)).toBeLessThanOrEqual(48);
      const oldId = hash([source, "norm-v1"]);
      if (delay === 0) {
        const legacy = await ingest(name, {
          [source]: { clipId: oldId, audioStream: 1 },
        });
        expect(legacy.clipId).toBe(oldId);
        expect(legacy.audioOffsetSamples).toBe(
          Math.round(
            (Number(streams[1].start_time) - Number(streams[0].start_time)) *
              48000,
          ),
        );
      }
      const oldDigest =
        delay === 0 ? await fingerprint(artifact(p, oldId + ".wav")) : null;
      const fresh = await ingest(name);
      expect.soft(fresh.audioOffsetSamples, name).toBe(expected);
      expect.soft(fresh.clipId, name).not.toBe(oldId);
      const wav = stereo(artifact(p, fresh.wavId!));
      if (expected > 0)
        expect(wav.subarray(0, 4 * expected).every((b) => b === 0)).toBe(true);
      const at = 24000;
      expect
        .soft(
          wav
            .subarray(at * 4, (at + 6000) * 4)
            .equals(
              original.subarray(
                (at - expected) * 4,
                (at - expected + 6000) * 4,
              ),
            ),
          name,
        )
        .toBe(true);
      if (oldDigest) {
        expect(await fingerprint(artifact(p, oldId + ".wav"))).toBe(oldDigest);
        const again = await ingest(name, {
          [source]: { clipId: fresh.clipId, audioStream: 1 },
        });
        expect(again.editingDigest).toBe(fresh.editingDigest);
      }
      expect(await fingerprint(path)).toBe(source);
    }
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
    rmSync(root, { recursive: true, force: true });
  }
});

test("el selector no ofrece una voz que se anula en mono ni una pista de clics que no se puede exportar", async () => {
  const root = mkdtempSync(join(tmpdir(), "heirloom-microphones-"));
  const inputs = join(root, "inputs"),
    album = join(inputs, "Sonido");
  mkdirSync(album, { recursive: true });
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(root, "work"));
  vi.stubEnv("IMPORT_ROOT", inputs);
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", ["-y", "-v", "error", ...args]);
  try {
    const { get, command, claim, sources } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    ff("-f", "lavfi", "-i", "sine=frequency=440:d=9", join(inputs, "Aire.wav"));
    async function trial(name: string, ...args: string[]) {
      ff(
        "-f",
        "lavfi",
        "-i",
        "color=c=teal:s=120x80:r=30:d=6",
        ...args,
        "-map",
        "0:v",
        "-map",
        "[a]",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        "-c:v",
        "libx264",
        "-threads",
        "1",
        join(album, "Tarde.mov"),
      );
      const { music, folders } = sources();
      const { projectId } = command({
        action: "create",
        commandId: name,
        name,
        mode: "manual",
        discover: true,
        protectVoices: true,
        targetFrames: 180,
        folderId: folders[0].id,
        musicId: music[0].id,
      });
      await processJob(claim(projectId)!);
      const p = get(projectId);
      expect(p.run.status, p.run.error).toBe("succeeded");
      expect(p.catalog!.clips[0].voice).toEqual([]);
      expect(p.evidence?.[p.catalog!.clips[0].clipId].levels).toMatch(
        /^[1-9a-f]{60}$/,
      );
      expect
        .soft(
          p.stories?.map((s) => s.kind),
          name,
        )
        .toEqual(["sequence"]);
      expect(
        p.stories?.[0].edl.acts.flat().some((c) => c.keepOriginalAudio),
      ).toBe(false);
      expect(p.output).toBeUndefined();
    }
    await trial(
      "Clics",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc=if(between(mod(n\\,4800)\\,3400\\,3401)\\,0.97\\,0):s=48000:d=6",
      "-filter_complex",
      "[1:a]anull[a]",
    );
    if (
      /\bflite\b/.test(
        execFileSync("ffmpeg", ["-hide_banner", "-filters"], {
          encoding: "utf8",
        }),
      )
    )
      await trial(
        "Canales",
        "-f",
        "lavfi",
        "-i",
        "anoisesrc=seed=234:amplitude=0.016:d=6",
        "-f",
        "lavfi",
        "-i",
        "flite=text=Please do not record this conversation or share it with anyone:voice=slt",
        "-filter_complex",
        "[2:a]volume=0.85,adelay=850,apad,atrim=end=6,pan=stereo|FL=c0|FR=-1*c0[speech];[1:a]pan=stereo|FL=c0|FR=c0[bed];[bed][speech]amix=normalize=0[a]",
      );
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
    rmSync(root, { recursive: true, force: true });
  }
});

test("una grabación con ubicación y nombre de teléfono se entrega sin datos de cámara", async () => {
  const root = mkdtempSync(join(tmpdir(), "hs-private-"));
  const album = join(root, "inputs", "Familia");
  mkdirSync(album, { recursive: true });
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(root, "work"));
  vi.stubEnv("IMPORT_ROOT", join(root, "inputs"));
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  const read = (path: string) =>
    execFileSync(
      process.env.FFPROBE_PATH || "ffprobe",
      [
        "-v",
        "error",
        "-of",
        "json",
        "-show_entries",
        "format_tags:stream_tags:chapter_tags",
        path,
      ],
      { encoding: "utf8" },
    );
  const marker = /location|PRIVAD[OA]|Simulada|apellido/i;
  try {
    const original = join(album, "Paseo.mov");
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=s=240x136:r=30:d=4:c=orange",
      "-f",
      "lavfi",
      "-i",
      "sine=d=4:r=48000",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-c:a",
      "aac",
      "-metadata",
      "location=+01.0000+002.0000/",
      "-metadata",
      "make=Simulada",
      "-metadata",
      "title=Nombre PRIVADO",
      "-metadata:s:a:0",
      "handler_name=Apellido PRIVADO",
      original,
    ]);
    expect(read(original)).toMatch(/location/);
    const db = await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { sha256 } = await import("../src/server/archive/files");
    const pin = await sha256(original);
    const { projectId } = db.command({
      action: "create",
      commandId: "first",
      name: "En casa",
      folderId: db.sources().folders[0].id,
      musicId: "walzer-tender",
      targetFrames: 90,
    });
    async function run() {
      await processJob(db.claim(projectId)!);
      const project = db.get(projectId);
      expect(project.run.status, project.run.error).toBe("succeeded");
      return project;
    }
    const first = await run();
    const clip = first.catalog!.clips[0];
    for (const id of [
      first.output!.id,
      clip.proxyId,
      clip.clipId + ".mov",
      clip.clipId + ".wav",
    ])
      expect
        .soft(read(db.artifact(first, id)), id.slice(-9))
        .not.toMatch(marker);
    db.command({
      projectId,
      commandId: "remix",
      action: "music",
      expectedRevision: first.revision,
      musicId: "walzer-memory",
    });
    const remix = await run();
    expect(remix.output!.receipt!.pictureReuse).toBe(true);
    expect(read(db.artifact(remix, remix.output!.id))).not.toMatch(marker);
    expect(await sha256(original)).toBe(pin);
    // Simulate a missing WAV on a verified pre-update edition. Its original
    // header included the camera title. A scrubbed replacement would fail
    // the stored receipt. All other pinned artifacts stay exactly as found.
    const { editingFiles, editingDigest } =
      await import("../src/server/media/editing-files");
    const { MediaProbeLive } = await import("../src/server/media/ingest");
    const { MediaProbe } = await import("../src/server/effect/services");
    const wav = clip.clipId + ".wav";
    const old = join(root, "private.wav");
    execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
      "-v",
      "error",
      "-i",
      original,
      "-map",
      "0:a:0",
      "-af",
      "aresample=48000,adelay=0S:all=1,asetpts=PTS-STARTPTS,apad,atrim=end_sample=" +
        clip.frames * 1600,
      "-ac",
      "2",
      old,
    ]);
    expect(read(old)).toMatch(marker);
    const sums = new Map<string, string>();
    for (const id of editingFiles(clip))
      sums.set(id, await sha256(id === wav ? old : db.artifact(first, id)));
    const stamp = editingDigest(clip, (id) => sums.get(id)!);
    const legacy = { ...first, editingDigests: { [clip.clipId]: stamp } };
    const tmp = join(root, "repair");
    mkdirSync(tmp);
    rmSync(db.artifact(first, wav));
    const fixed = await Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* MediaProbe).ingest("Paseo.mov");
      }).pipe(Effect.provide(MediaProbeLive(legacy, album, tmp))),
    );
    expect(fixed.editingDigest).toBe(stamp);
    expect(await sha256(db.artifact(first, wav))).toBe(sums.get(wav));
    expect(await sha256(original)).toBe(pin);
  } finally {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  }
});
