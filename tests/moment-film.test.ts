import { expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { hash } from "../src/server/editorial/bounds";
import { sha256 } from "../src/server/archive/files";
import { exportProject } from "../src/server/archive/export";
import { duplicateProject } from "../src/server/archive/restore";
import { cutawayWindow } from "../src/cutaway";

function ff(...args: string[]) {
  return execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-loglevel",
      "error",
      "-filter_threads",
      "1",
      "-threads",
      "1",
      ...args,
    ],
    { maxBuffer: 4 * 1024 * 1024 },
  );
}

test("the protected recording and its central photo move together through approval, AAC and a portable copy", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "protected-film-"));
  const work = join(tmp, "work"),
    inputs = join(tmp, "inputs"),
    album = join(inputs, "album");
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  vi.stubGlobal("fetch", () => {
    throw Error("Unexpected network access");
  });
  try {
    mkdirSync(album, { recursive: true });
    // Nonmusical calibration signals. The 540 and 900 Hz bursts are
    // separated by a 12-frame breath. The two outside tones must stay muted.
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=red:s=192x108:r=30:d=7",
      "-f",
      "lavfi",
      "-i",
      "aevalsrc='0.12*sin(2*PI*t*if(lt(t,2),1200,if(lt(t,3.3),540,if(lt(t,3.7),0,if(lt(t,5),900,1380)))))':s=48000:d=7",
      "-c:a",
      "pcm_s16le",
      "-threads",
      "1",
      join(album, "recording.mov"),
    );
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=blue:s=192x108",
      "-frames:v",
      "1",
      "-threads",
      "1",
      join(album, "photo.png"),
    );
    ff(
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=300:r=48000:d=7",
      "-ac",
      "2",
      join(inputs, "bed.wav"),
    );
    const db = await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { bedFilter } = await import("../src/server/render/ffmpeg");
    const { projectId } = db.command({
      action: "create",
      commandId: "create",
      name: "Test",
      targetFrames: 180,
      photos: true,
      folderId: hash("album"),
      musicId: hash("bed.wav"),
    });
    async function render() {
      await processJob(db.claim(projectId)!);
      const p = db.get(projectId);
      expect(p.run.status, p.run.error).toBe("succeeded");
      expect(p.output?.receipt?.final).toMatchObject({
        frames: 180,
        passed: true,
      });
      return p;
    }
    const first = await render();
    const { clipId } = first.catalog!.clips.find((c) => c.hasAudio)!;
    const cutawayPhotoId = first.catalog!.clips.find((c) => c.photo)!.clipId;
    const mark = {
      clipId,
      cutawayPhotoId,
      inFrame: 60,
      outFrame: 150,
      keepOriginalAudio: true,
      muteMusic: true,
    };
    const draft = (start: number) => ({
      acts: [
        [
          {
            clipId,
            inFrame: 60 - start,
            outFrame: 60,
            keepOriginalAudio: false,
          },
        ],
        [mark],
        [
          {
            clipId,
            inFrame: 150,
            outFrame: 240 - start,
            keepOriginalAudio: false,
          },
        ],
      ],
    });
    const expectedCatalogHash = first.edl!.catalogHash;
    const base = { projectId, expectedCatalogHash };
    db.command({
      ...base,
      action: "save",
      commandId: "keep",
      expectedRevision: 1,
      keepShot: 2,
      draft: draft(45),
    });
    const saved = await render();
    const start = 32;
    db.command({
      ...base,
      action: "propose",
      commandId: "move",
      expectedRevision: 2,
      draft: draft(start),
    });
    expect(db.claim(projectId)).toBeUndefined();
    db.command({
      projectId,
      action: "accept",
      commandId: "accept",
      proposalId: db.get(projectId).proposalId,
      expectedRevision: 2,
    });
    const moved = await render();
    expect(moved.edl?.keptMoment).toEqual(saved.edl?.keptMoment);
    expect(await sha256(db.artifact(saved, saved.output!.id))).toBe(
      saved.output!.receipt!.final.sha256,
    );
    const movie = db.artifact(moved, moved.output!.id);
    const picture = ff(
      "-i",
      movie,
      "-vf",
      "scale=1:1,format=rgb24",
      "-f",
      "rawvideo",
      "-",
    );
    const photo = cutawayWindow(mark)!;
    const blue = Array.from(
      { length: 180 },
      (_, i) => picture[3 * i + 2] > picture[3 * i],
    );
    expect(blue).toEqual(
      blue.map((_, i) => i >= start + photo.start && i < start + photo.end),
    );
    const bed = ff(
      "-i",
      join(inputs, "bed.wav"),
      "-af",
      "asetnsamples=n=240:p=0,volume='1" +
        bedFilter(moved.edl!) +
        "':eval=frame",
      "-ac",
      "1",
      "-f",
      "s16le",
      "-",
    );
    expect(
      bed.subarray(start * 3200, (start + 90) * 3200).every((b) => b === 0),
    ).toBe(true);
    const pcm = ff("-i", movie, "-ac", "1", "-ar", "48000", "-f", "f32le", "-");
    const samples = new Float32Array(
      pcm.buffer,
      pcm.byteOffset,
      pcm.length / 4,
    );
    // Each frame contains a whole number of cycles. Allow 1% absolute
    // full-scale leakage in the delivered AAC at the unwanted frequencies.
    function level(frame: number, hz: number) {
      let re = 0,
        im = 0;
      for (let i = 0; i < 1600; i++) {
        const sample = samples[frame * 1600 + i],
          angle = (2 * Math.PI * i * hz) / 48000;
        re += sample * Math.cos(angle);
        im += sample * Math.sin(angle);
      }
      return Math.hypot(re, im) / 800;
    }
    for (let frame = 0; frame < 180; frame++) {
      const t = frame - start;
      if (t >= 0 && t < 90) {
        expect(level(frame, 300)).toBeLessThan(0.01);
        if (t < 39 || t >= 51)
          expect(level(frame, t < 39 ? 540 : 900)).toBeGreaterThan(0.05);
        if (t >= 40 && t < 50)
          expect(Math.max(level(frame, 540), level(frame, 900))).toBeLessThan(
            0.01,
          );
      }
      expect(Math.max(level(frame, 1200), level(frame, 1380))).toBeLessThan(
        0.01,
      );
    }
    expect(Math.min(level(12, 300), level(150, 300))).toBeGreaterThan(0.05);
    const backup = join(tmp, "copy");
    await exportProject(projectId, backup, {
      work,
      inputs,
      transcripts: false,
      originals: false,
    });
    const restored = db.get(
      await duplicateProject(
        backup,
        await sha256(join(backup, "project.json")),
      ),
    );
    expect(restored.edl?.keptMoment).toEqual(saved.edl?.keptMoment);
    expect(restored.output?.receipt?.final.sha256).toBe(
      moved.output?.receipt?.final.sha256,
    );
    // One protected voice fills half of this dry recording. Reducing
    // both outside voices by 9 dB would require boosting the protected
    // one to meet loudness. Preserve the export and make repair possible.
    const dry = draft(start);
    db.command({
      action: "save",
      projectId: restored.id,
      commandId: "too-quiet",
      expectedRevision: restored.revision,
      draft: {
        acts: dry.acts.map((act, i) =>
          i === 1
            ? act
            : act.map((c) => ({
                ...c,
                muteMusic: true,
                keepOriginalAudio: true,
                originalReduction: 9,
              })),
        ),
      },
    });
    await processJob(db.claim(restored.id)!);
    const stopped = db.get(restored.id);
    expect(stopped.run.status, stopped.run.error).toBe("failed");
    expect(stopped.run.error).toMatch(/Montaje.*0 dB/);
    expect(stopped.edl!.keptMoment).toEqual(restored.edl?.keptMoment);
    expect(stopped.output).toEqual(restored.output);
    expect(await sha256(db.artifact(stopped, stopped.output!.id))).toBe(
      moved.output?.receipt?.final.sha256,
    );
    db.command({
      action: "save",
      projectId: restored.id,
      commandId: "recover",
      expectedRevision: stopped.revision,
      draft: draft(start),
    });
    await processJob(db.claim(restored.id)!);
    const recovered = db.get(restored.id);
    expect(recovered.run.status, recovered.run.error).toBe("succeeded");
    expect(recovered.edl?.keptMoment).toEqual(saved.edl?.keptMoment);
    expect(recovered.output?.receipt?.final.passed).toBe(true);
    // Simulate a previously indexed, automatic project after the account
    // has been disconnected. Asking for a new order is still fully local.
    const sql = new DatabaseSync(join(work, "jobs.sqlite"));
    try {
      sql.prepare("UPDATE projects SET data=? WHERE id=?").run(
        JSON.stringify({
          ...moved,
          mode: "automatic",
          fromGooglePhotos: true,
          limitedUse: false,
          consent: false,
        }),
        projectId,
      );
    } finally {
      sql.close();
    }
    db.command({
      action: "direct",
      commandId: "other-automatic",
      projectId,
      expectedRevision: moved.revision,
    });
    // These three cuts are one unbroken take. The centre photograph
    // changes the visible frame while the recording continues.
    const continuous = await render();
    expect(continuous.proposal).toBeUndefined();
    expect(continuous.run.otherCutNotice).toBe("continuous");
    expect(continuous.edl).toEqual(moved.edl);
    expect(continuous.output).toEqual(moved.output);
    expect(continuous.usage).toEqual(moved.usage);
    // With a separate final photograph a different order is possible.
    // Exercise it on the same disconnected automatic project.
    const end = {
      clipId: cutawayPhotoId,
      inFrame: 0,
      outFrame: 90 - start,
      keepOriginalAudio: false,
    };
    const separate = draft(start);
    db.command({
      ...base,
      action: "save",
      commandId: "photo-ending",
      expectedRevision: continuous.revision,
      draft: { acts: [separate.acts[0], separate.acts[1], [end]] },
    });
    const withPhoto = await render();
    db.command({
      action: "direct",
      commandId: "automatic-separate",
      projectId,
      expectedRevision: withPhoto.revision,
    });
    const alternative = await render();
    expect(
      alternative.proposal!.acts.flat().map((c) => [c.clipId, c.inFrame]),
    ).toEqual([
      [cutawayPhotoId, 0],
      [clipId, 60 - start],
      [clipId, 60],
    ]);
    expect(alternative.proposal?.keptMoment).toEqual(moved.edl?.keptMoment);
    expect(alternative.proposal?.acts).not.toEqual(withPhoto.edl!.acts);
    expect(alternative.output).toEqual(withPhoto.output);
    expect(alternative.usage).toEqual(moved.usage);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(tmp, { recursive: true, force: true });
  }
});
