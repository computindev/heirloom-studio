import { useEffect, useMemo, useState } from "react";
import type { RecordingLevelChange } from "./proposal-review";

export type LevelPassage = {
  level: RecordingLevelChange;
  side: "saved" | "proposal";
};

async function digest(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

// Blob URLs keep seeking local to this listening request. Switching sides
// cancels outstanding encodes and releases both the picture and score.
export function usePassageMedia(
  url: string | undefined,
  scoreUrl?: string,
  identity?: string,
  expectedSnapshot?: string,
) {
  const [attempt, setAttempt] = useState(0);
  // Each transition owns its URLs, even A → B → A before B finishes.
  const key = useMemo(
    () => ({ url, scoreUrl, identity, expectedSnapshot, attempt }),
    [url, scoreUrl, identity, expectedSnapshot, attempt],
  );
  const [done, setDone] = useState<{
    key: typeof key;
    snapshot?: string;
    video?: string;
    score?: string;
  }>();
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    const blobs: string[] = [];
    function release() {
      ctrl.abort();
      for (const object of blobs.splice(0)) URL.revokeObjectURL(object);
    }
    async function load(source: string, type: string, snapshot?: string) {
      const signature =
        snapshot && (await digest(JSON.stringify([source, snapshot])));
      const res = await fetch(source, {
        signal: ctrl.signal,
        headers: signature ? { "X-Heirloom-Selection": signature } : undefined,
        cache: "no-store",
        redirect: "error",
      });
      if (
        !res.ok ||
        (signature && res.headers.get("X-Heirloom-Selection") !== signature) ||
        res.headers.get("X-Heirloom-Passage") !== "1" ||
        res.headers.get("Content-Type") !== type
      )
        throw Error();
      const blob = await res.blob();
      ctrl.signal.throwIfAborted();
      const object = URL.createObjectURL(blob);
      blobs.push(object);
      return object;
    }
    async function prepare() {
      const snapshot = identity && (await digest(identity));
      if (expectedSnapshot && snapshot !== expectedSnapshot) throw Error();
      const [video, score] = await Promise.all([
        load(url!, "video/mp4", snapshot),
        scoreUrl && load(scoreUrl, "audio/mp4", snapshot),
      ]);
      if (!ctrl.signal.aborted) setDone({ key, video, score, snapshot });
    }
    prepare().catch(() => {
      if (!ctrl.signal.aborted) {
        release();
        setDone({ key });
      }
    });
    return release;
  }, [key, url, scoreUrl, identity, expectedSnapshot]);
  const current = done?.key === key ? done : undefined;
  return {
    snapshot: current?.snapshot,
    video: current?.video,
    score: current?.score,
    pending: !!url && !current,
    failed: !!url && !!current && !current.video,
    retry: () => setAttempt((n) => n + 1),
  };
}
