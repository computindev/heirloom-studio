import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { captionTimestamp } from "../captions";
import { post, subtitles } from "./client";
import type { Candidate, ReviewedCaptions } from "./contract";

export function CaptionChoice({
  candidate,
  manage,
  screen,
}: {
  candidate: Candidate;
  manage: string;
  screen: boolean;
}) {
  const [source, choose] = useState<"studio" | "local" | null>(null);
  const client = useQueryClient();
  const review = useMutation({
    mutationKey: ["caption-review"],
    mutationFn: () =>
      post<ReviewedCaptions | null>(manage, {
        action: "review-captions",
        project: candidate.project,
        revision: candidate.revision,
        artifactId: candidate.artifactId,
        sha256: candidate.sha256,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["house"] }),
    gcTime: 0,
  });
  const saved = review.data;
  const changed =
    saved && saved.generation !== candidate.ownerCaptionGeneration;
  return (
    <>
      {candidate.captionSha256 && (
        <label className="check">
          <input
            type="checkbox"
            name="cc"
            checked={source === "studio"}
            onChange={(e) => choose(e.target.checked ? "studio" : null)}
          />{" "}
          Incluir los subtítulos de Studio
        </label>
      )}
      {screen && (candidate.ownerCaptionGeneration || !review.isIdle) && (
        <section className="local-captions" aria-label="Subtítulos locales">
          <button
            type="button"
            disabled={review.isPending}
            onClick={() => {
              if (source === "local") choose(null);
              review.mutate();
            }}
          >
            {review.isPending
              ? "Verificando la pista…"
              : "Revisar la pista local"}
          </button>
          {review.isError && (
            <p role="alert">
              No se pudo leer la pista local. Comprueba la película y vuelve a
              intentarlo.
            </p>
          )}
          {review.isSuccess && !saved && (
            <p role="status">
              Esta edición ya no tiene una pista local guardada.
            </p>
          )}
          {saved && (
            <>
              <p>
                {subtitles(saved.track.language)} · {saved.track.cues.length}{" "}
                {saved.track.cues.length === 1 ? "frase" : "frases"}
              </p>
              <ol aria-label="Frases de la pista local" tabIndex={0}>
                {saved.track.cues.map((cue) => (
                  <li key={cue.inFrame}>
                    <small>
                      {captionTimestamp(cue.inFrame)} –{" "}
                      {captionTimestamp(cue.outFrame)}
                    </small>
                    {cue.text}
                  </li>
                ))}
              </ol>
              {changed && (
                <p role="alert">
                  La pista local cambió. Vuelve a revisarla antes de
                  compartirla.
                </p>
              )}
              <label className="check">
                <input
                  type="checkbox"
                  name="localGeneration"
                  ref={(input) => {
                    input?.setCustomValidity(
                      changed && source === "local"
                        ? "Vuelve a revisar la pista local."
                        : "",
                    );
                  }}
                  value={saved.generation}
                  checked={source === "local"}
                  disabled={!!changed && source !== "local"}
                  onChange={(e) => choose(e.target.checked ? "local" : null)}
                />{" "}
                Incluir esta pista local en la TV
              </label>
              {source === "local" && (
                <input
                  type="hidden"
                  name="localDigest"
                  value={saved.captionSha256}
                />
              )}
              {candidate.captionSha256 && (
                <small>La TV recibirá una sola pista de subtítulos.</small>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
