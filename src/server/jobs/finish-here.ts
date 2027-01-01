import { Schema as S } from "effect";
import { canFinishHere } from "../../assembly";
import type { Project } from "../../schemas/commands";
import { Catalog } from "../../schemas/contracts";

// Keep the same recording and its withheld windows when reimport replaces
// the catalog. An absent original may return in a later selection.
export function rememberLocalAudio(p: Project) {
  if (!p.localOnly || !p.catalog) return;
  for (const clip of p.catalog.clips) {
    if (!clip.hasAudio) continue;
    const pins = (p.refreshAudio ??= {});
    const previous = pins[clip.sourceHash];
    const saved = previous?.clipId === clip.clipId ? previous : undefined;
    pins[clip.sourceHash] = {
      clipId: clip.clipId,
      audioStream: p.evidence?.[clip.clipId]?.audioStream ?? saved?.audioStream,
      reservedVoice: clip.reservedVoice ?? saved?.reservedVoice,
    };
  }
}

// Called inside the owner command transaction. A successful audio response
// can coexist with an image error on the same clip. Never clear that error
// on the cloud catalog. Rebuild from prepared local fields first, before a
// queued, cancelled or interrupted run can be seen by search or backup.
export function finishHere(p: Project) {
  if (!canFinishHere(p) || !p.catalog)
    throw Error(
      "Solo puedes pasar a local si falló el primer montaje con los clips preparados.",
    );
  const evidence: Project["evidence"] = {};
  const clips = p.catalog.clips.map((c, i) => {
    const entry = p.evidence?.[c.clipId];
    if (entry) {
      const { audioModel, visionModel, promptVersion, ...technical } = entry;
      evidence[c.clipId] = { ...technical, provider: "local" };
    }
    // As in a private archive, retain only withheld speech timings, so
    // discarding the words cannot automatically open a private microphone.
    const reservedVoice = [
      ...(c.reservedVoice ?? []),
      ...(c.transcript ?? []).map(({ inFrame, outFrame }) => ({
        inFrame,
        outFrame,
      })),
    ];
    return {
      clipId: c.clipId,
      sourceHash: c.sourceHash,
      frames: c.frames,
      hasAudio: c.hasAudio,
      proxyId: c.proxyId,
      keyframeIds: c.keyframeIds,
      motion: c.motion,
      signature: c.signature,
      focusFrame: c.focusFrame,
      photo: c.photo,
      photoRgb: c.photoRgb,
      description: "Clip " + (i + 1),
      ...(reservedVoice.length ? { reservedVoice } : {}),
      transcript: null,
      voice: null,
      laughter: null,
      emotionScore: null,
      visualQuality: null,
    };
  });
  p.catalog = S.decodeUnknownSync(Catalog)({ ...p.catalog, clips });
  p.evidence = evidence;
  p.indexErrors = undefined;
  p.mode = "manual";
  p.localOnly = true;
  p.consent = false;
  p.limitedUse = false;
  p.interpretDialogue = false;
  p.adaptScore = false;
  rememberLocalAudio(p);
}
