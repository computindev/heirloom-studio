import { Schema as S } from "effect";
import { firstRecording } from "../../first-recording";
import { voiceScope } from "../../first-voice";
import { projectId } from "../archive/format";
import { sha256, unchangedFile } from "../archive/files";
import { compile, hash } from "../editorial/bounds";
import { renderPassage } from "../media/passage";
import { verifiedTake } from "../media/verified-take";
import { local } from "./local.server";
import { currentCopy } from "./screening-copy.server";

const Digest = S.String.check(S.isPattern(/^[0-9a-f]{64}$/));
const parse = S.decodeUnknownSync(
  S.Struct({
    projectId: S.String.check(S.isMaxLength(100)),
    origin: S.String.check(S.isMaxLength(256)),
    catalog: Digest,
    receipt: Digest,
    confirm: S.optionalKey(Digest),
  }),
  { onExcessProperty: "error" },
);
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
function unavailable(status = 409) {
  return new Response(null, { status, headers });
}

// The viewer supplies an edition, never an arbitrary file name or audio
// interval. Recompute the complete run and all privacy decisions locally.
function resolve(input: ReturnType<typeof parse>) {
  const copy = currentCopy(input.projectId);
  const p = copy.project;
  if (
    input.origin !== voiceScope(p, 1) ||
    input.catalog !== p.edl?.catalogHash ||
    hash(p.catalog) !== input.catalog
  )
    throw Error();
  const plan = firstRecording(p);
  if (
    !plan ||
    copy.editionDigests?.[plan.clip.clipId] !== input.receipt ||
    p.editingDigests?.[plan.clip.clipId] !== input.receipt
  )
    throw Error();
  compile({ acts: plan.acts }, p.catalog!, p.revision);
  const token = hash([
    copy.snapshot,
    input.receipt,
    plan.acts,
    plan.inFrame,
    plan.outFrame,
  ]);
  if (input.confirm && input.confirm !== token) throw Error();
  return { plan, copy, token };
}

let preparing = 0;
export async function firstListen(req: Request, data: unknown) {
  try {
    local(req);
  } catch {
    return unavailable(403);
  }
  if (req.method !== "POST") return unavailable(405);
  if (preparing >= 2) return unavailable(429);
  preparing++;
  try {
    const input = parse(data);
    projectId(input.projectId);
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(120000)]);
    signal.throwIfAborted();
    const { copy, plan, token } = resolve(input);
    const film = unchangedFile(copy.file);
    if ((await sha256(copy.file, signal)) !== copy.masterSha256)
      return unavailable();
    const take = await verifiedTake(
      copy.project,
      plan.clip,
      input.receipt,
      signal,
    );
    if (!take.audio) return unavailable();
    const verify = () => {
      take.check();
      film();
      if (resolve(input).token !== token) throw Error();
    };
    verify();
    if (input.confirm) return new Response(null, { status: 204, headers });
    const bytes = await renderPassage(
      {
        video: take.proxy,
        audio: take.audio,
        from: plan.inFrame,
        to: plan.outFrame,
      },
      signal,
    );
    verify();
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...headers,
        "Content-Type": "video/mp4",
        "X-Heirloom-Listen": token,
      },
    });
  } catch {
    return unavailable();
  } finally {
    preparing--;
  }
}
