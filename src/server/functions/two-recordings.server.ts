import { uuid } from "../../tv/contract";
import { randomUUID } from "node:crypto";
import {
  listPairs,
  pairDigest,
  removalStamp,
  readPair,
  removePair,
  storePair,
} from "../media/private-pairs";
import { Schema as S } from "effect";
import { getRequest } from "@tanstack/react-start/server";
import {
  finderInput,
  recordingBreakFrames,
  type YearPhraseMatch,
} from "../../library-finder-contract";
import { canMarkRange } from "../../voice-mark";
import { enoughSpace } from "../archive/files";
import { hash } from "../editorial/bounds";
import { get, jobScratch, root } from "../jobs/db";
import { verifiedTake } from "../media/verified-take";
import { maxPairBytes, renderRecordings } from "../media/two-recordings";
import { lookupLibrary } from "./finder.server";
import { local } from "./local.server";

const review = S.String.check(S.isPattern(/^[sl][a-f0-9]{64}$/));
const Input = S.Struct({
  clue: S.Unknown,
  keep: S.optionalKey(uuid),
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
  checks: (() => void)[],
  signal: AbortSignal,
) {
  const take = await verifiedTake(project, clip, pin, signal);
  if (!take.audio) throw Error();
  checks.push(take.check);
  return {
    picture: take.picture,
    sound: take.audio,
    from: hit.inFrame,
    to: hit.outFrame,
  };
}

const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const reviews = new Map<
  string,
  {
    selection: string;
    bytes: Buffer;
    sha256: string;
    frames: number;
    removal: string | undefined;
    expires: number;
    timer: NodeJS.Timeout;
  }
>();
function remember(selection: string, bytes: Buffer, frames: number) {
  // Two previews, each at most 32 MiB. Expire even if no further request arrives.
  if (reviews.size >= 2) {
    const [key, oldest] = reviews.entries().next().value!;
    clearTimeout(oldest.timer);
    reviews.delete(key);
  }
  const key = randomUUID();
  const lifetime = 30 * 60_000;
  const timer = setTimeout(() => {
    reviews.delete(key);
  }, lifetime).unref();
  // Missing shelf access must not break the independent preview or MP4 download.
  let removal: string | undefined;
  try {
    removal = removalStamp(root);
  } catch {
    /* refuse a later keep */
  }
  reviews.set(key, {
    removal,
    selection,
    bytes,
    sha256: pairDigest(bytes),
    frames,
    expires: Date.now() + lifetime,
    timer,
  });
  return key;
}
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
    const kept = input.keep && reviews.get(input.keep);
    if (input.keep && (!kept || kept.expires <= Date.now()))
      return new Response(null, { status: 410, headers });
    if (kept && kept.selection !== input.prepared) throw Error();
    const checks: (() => void)[] = [];
    const first = await verify(selection.a, checks, signal);
    const second = await verify(selection.b, checks, signal);
    function recheck() {
      signal.throwIfAborted();
      if (resolve(input).prepared !== selection.prepared) throw Error();
      for (const check of checks) check();
    }
    recheck();
    // A save uses the retained server bytes. A download uses the browser blob.
    if (kept && input.keep) {
      status = 503;
      await enoughSpace(root, kept.bytes.length * 2);
      const key = input.keep;
      if (kept.removal === undefined)
        return new Response(null, { status: 410, headers });
      const id = storePair(
        root,
        kept.bytes,
        kept.sha256,
        kept.frames,
        (removal) => {
          status = 410;
          if (
            removal !== kept.removal ||
            reviews.get(key) !== kept ||
            Date.now() >= kept.expires
          )
            throw Error();
          status = 409;
          recheck();
          status = 503;
        },
      );
      return Response.json({ id }, { headers });
    }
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
      const frames =
        first.to - first.from + recordingBreakFrames + second.to - second.from;
      const receipt = remember(selection.prepared, bytes, frames);
      return new Response(new Uint8Array(bytes), {
        headers: {
          ...headers,
          "Content-Type": "video/mp4",
          "X-Heirloom-Pair": receipt,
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

const parseShelf = S.decodeUnknownSync(
  S.Union([
    S.Struct({ action: S.Literal("list") }),
    S.Struct({ action: S.Literals(["watch", "remove"]), id: uuid }),
  ]),
  { onExcessProperty: "error" },
);

export function ownerPairs(raw: unknown) {
  local(getRequest());
  try {
    const input = parseShelf(raw);
    if (input.action === "list")
      return Response.json(listPairs(root), { headers });
    if (input.action === "remove") {
      if (removePair(root, input.id)) {
        for (const review of reviews.values()) clearTimeout(review.timer);
        reviews.clear();
      }
      return new Response(null, { status: 204, headers });
    }
    const film = readPair(root, input.id);
    if (film)
      return new Response(new Uint8Array(film.bytes), {
        headers: { ...headers, "Content-Type": "video/mp4" },
      });
    return new Response(null, { status: 404, headers });
  } catch {
    return new Response(null, { status: 409, headers });
  }
}
