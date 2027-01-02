import { Schema as S } from "effect";
import { getRequest } from "@tanstack/react-start/server";
import {
  finderInput,
  type YearPhraseMatch,
} from "../../library-finder-contract";
import { canMarkRange } from "../../voice-mark";
import { enoughSpace, sha256, unchangedFile } from "../archive/files";
import { hash } from "../editorial/bounds";
import { artifact, get, inside, jobScratch, root } from "../jobs/db";
import { editingDigest, editingFiles, masterId } from "../media/editing-files";
import { maxPairBytes, renderRecordings } from "../media/two-recordings";
import { lookupLibrary } from "./finder.server";
import { local } from "./local.server";

const review = S.String.check(S.isPattern(/^[sl][a-f0-9]{64}$/));
const Input = S.Struct({
  clue: S.Unknown,
  first: review,
  second: review,
  prepared: S.optionalKey(S.String.check(S.isPattern(/^[a-f0-9]{64}$/))),
});
const parse = S.decodeUnknownSync(Input, { onExcessProperty: "error" });

function source(hit: YearPhraseMatch) {
  const project = get(hit.projectId);
  const clip = project.catalog?.clips[hit.clipNumber - 1];
  const pin = clip && project.editingDigests?.[clip.clipId];
  if (
    !clip ||
    !pin ||
    project.catalog?.fps !== 30 ||
    project.id !== hit.projectId ||
    project.catalog?.projectId !== project.id ||
    !hit.reasons.includes("ownerVoice") ||
    hash(clip) !== hit.clipSnapshot ||
    !canMarkRange(clip, hit.inFrame, hit.outFrame)
  )
    throw Error();
  return { project, clip, pin, hit };
}

// A pair of individual listening URLs does not establish a shared phrase.
// Run the exact opt-in lookup again. The notebook owns both ranges and their order.
function resolve(input: typeof Input.Type) {
  const clue = finderInput(input.clue);
  if (!clue?.compareYears) throw Error();
  const list = lookupLibrary(clue);
  if (!list || !("matches" in list)) throw Error();
  const { matches } = list;
  function match(key: string) {
    const hit = matches.find((x) => "yearReview" in x && x.yearReview === key);
    if (!hit || !("documentedYear" in hit)) throw Error();
    return source(hit);
  }
  const a = match(input.first),
    b = match(input.second);
  if (
    a.hit.documentedYear >= b.hit.documentedYear ||
    a.clip.sourceHash === b.clip.sourceHash
  )
    throw Error();
  const portrait =
    a.project.format === "portrait" && b.project.format === "portrait";
  const prepared = hash([
    "two-recordings-v1",
    input.first,
    a.pin,
    input.second,
    b.pin,
    portrait,
  ]);
  if (input.prepared && input.prepared !== prepared) throw Error();
  return { a, b, portrait, prepared };
}

async function verify(
  { project, clip, pin, hit }: ReturnType<typeof source>,
  checks: (() => string)[],
  signal: AbortSignal,
) {
  const file = (name: string) =>
    inside(artifact(project, ""), artifact(project, name));
  const sums = new Map<string, string>();
  for (const name of editingFiles(clip)) {
    const path = file(name);
    checks.push(unchangedFile(path));
    sums.set(name, await sha256(path, signal));
  }
  if (editingDigest(clip, (name) => sums.get(name)!) !== pin) throw Error();
  return {
    picture: file(masterId(clip)),
    sound: file(clip.clipId + ".wav"),
    from: hit.inFrame,
    to: hit.outFrame,
  };
}

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
let preparing = 0;
export async function twoRecordings(raw: unknown, requestSignal: AbortSignal) {
  if (preparing >= 2) return new Response(null, { status: 429, headers });
  preparing++;
  let status = 409;
  try {
    const input = parse(raw);
    const signal = AbortSignal.any([
      requestSignal,
      AbortSignal.timeout(120000),
    ]);
    signal.throwIfAborted();
    const selection = resolve(input);
    const checks: (() => string)[] = [];
    const first = await verify(selection.a, checks, signal);
    const second = await verify(selection.b, checks, signal);
    function recheck() {
      signal.throwIfAborted();
      if (resolve(input).prepared !== selection.prepared) throw Error();
      for (const check of checks) check();
    }
    recheck();
    // Reauthorize a local download of the same blob the owner reviewed.
    // Never store the phrase or generate a second, possibly different, MP4.
    if (input.prepared) return new Response(null, { status: 204, headers });
    status = 503;
    await enoughSpace(root, maxPairBytes);
    const tmp = jobScratch(selection.a.project);
    try {
      const bytes = await renderRecordings(
        [first, second],
        tmp.path,
        selection.portrait,
        signal,
      );
      status = 409;
      recheck();
      return new Response(new Uint8Array(bytes), {
        headers: {
          ...headers,
          "Content-Type": "video/mp4",
          "X-Heirloom-Review": selection.prepared,
        },
      });
    } finally {
      tmp.release();
    }
  } catch {
    return new Response(null, { status, headers });
  } finally {
    preparing--;
  }
}

export function readTwoRecordings(data: unknown) {
  const request = getRequest();
  local(request);
  return twoRecordings(data, request.signal);
}
