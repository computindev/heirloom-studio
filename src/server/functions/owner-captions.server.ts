import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { Effect } from "effect";
import { local } from "./local.server";
import { CaptionError } from "../owner-captions";

export function privateCaptions<T>(operation: () => Promise<T>) {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
  return Effect.runPromise(
    Effect.tryPromise({
      try: async () => ({ ok: true as const, value: await operation() }),
      catch: (e) =>
        e instanceof CaptionError
          ? e.message
          : "No se pudo abrir o guardar la pista local. Revisa los datos e inténtalo de nuevo.",
    }).pipe(
      Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
    ),
  );
}

export {
  readOwnerCaptionTrack,
  writeOwnerCaptionTrack,
} from "../owner-captions";
