import { useEffect, useState } from "react";
import type { RecordingLevelChange } from "./proposal-review";

export type LevelPassage = {
  level: RecordingLevelChange;
  side: "saved" | "proposal";
};

// Blob URLs keep seeking local to this listening request. Switching sides
// cancels outstanding encodes and releases both the picture and score.
export function useLevelMedia(
  url: string | undefined,
  scoreUrl: string | undefined,
) {
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState<{
    key: string;
    video?: string;
    score?: string;
  }>();
  const key = [url, scoreUrl, attempt].join("|");
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    const blobs: string[] = [];
    function release() {
      ctrl.abort();
      for (const object of blobs.splice(0)) URL.revokeObjectURL(object);
    }
    async function load(source: string, type: string) {
      const res = await fetch(source, {
        signal: ctrl.signal,
        cache: "no-store",
        redirect: "error",
      });
      if (
        !res.ok ||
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
    Promise.all([
      load(url, "video/mp4"),
      scoreUrl && load(scoreUrl, "audio/mp4"),
    ]).then(
      ([video, score]) => {
        if (!ctrl.signal.aborted) setDone({ key, video, score });
      },
      () => {
        if (!ctrl.signal.aborted) {
          release();
          setDone({ key });
        }
      },
    );
    return release;
  }, [key, url, scoreUrl]);
  const current = done?.key === key ? done : undefined;
  return {
    video: current?.video,
    score: current?.score,
    pending: !!url && !current,
    failed: !!url && !!current && !current.video,
    retry: () => setAttempt((n) => n + 1),
  };
}
