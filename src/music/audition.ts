import { useEffect, useState } from "react";
import { scoreFor } from "../scores";

// Only synthesize on a listening request. A paused preview can reuse the WAV
// for seeking. Changing the cut length or mood cancels obsolete work.
export function useAudition(
  musicId: string,
  frames: number,
  originalFrames: number | "new" | undefined,
  playing: boolean,
  from = 0,
  to = frames,
) {
  const recompose =
    !!scoreFor(musicId) && !!originalFrames && frames !== originalFrames;
  const [attempt, retry] = useState(0);
  const key = recompose ? [musicId, frames, from, to, attempt].join("/") : "";
  const [done, setDone] = useState<{ key: string; url?: string }>();
  const result = key && done?.key === key ? done : undefined;
  const ready = !!result?.url || !recompose;
  const preparing = playing && recompose && !result;
  useEffect(() => {
    if (!preparing) return;
    let worker: Worker | undefined;
    let cancelled = false;
    const fail = () => {
      if (!cancelled) setDone({ key });
    };
    try {
      worker = new Worker(new URL("./audition.worker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
        if (cancelled) return;
        if (
          !(data instanceof ArrayBuffer) ||
          data.byteLength !== 44 + (to - from) * 6400
        )
          return fail();
        setDone({
          key,
          url: URL.createObjectURL(new Blob([data], { type: "audio/wav" })),
        });
      };
      worker.onerror = fail;
      worker.onmessageerror = fail;
      worker.postMessage({ mood: musicId, frames, from, to });
    } catch {
      fail();
    }
    const timeout = setTimeout(fail, 60000);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
      worker?.terminate();
    };
  }, [key, musicId, frames, from, to, preparing]);
  useEffect(() => {
    if (done && done.key !== key) setDone(undefined);
  }, [key, done]);
  useEffect(
    () => () => {
      if (done?.url) URL.revokeObjectURL(done.url);
    },
    [done],
  );
  return {
    recompose,
    ready,
    preparing,
    url: result?.url,
    failed: !!result && !ready,
    retry: () => retry((n) => n + 1),
  };
}
