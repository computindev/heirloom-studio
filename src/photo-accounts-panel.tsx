import { useRef, useState } from "react";
import {
  photoSlipBytes,
  readPhotoSlip,
  type PhotoAccount,
  type PhotoAccountRecord,
  type PhotoSlip,
} from "./photo-accounts";
import type { YearUpdate } from "./server/editorial/years";
import template from "./photo-account-invitation.html?raw";

type Review = {
  revision: number;
  slip: PhotoSlip;
  author: string;
  text: string;
  beforeArrival?: true;
};

const backupWarning =
  "Las copias guardadas anteriormente conservan el relato. Si recuperas una, vuelve a aplicar la retirada.";

function downloadInvitation(projectId: string, sourceHash: string) {
  // Both values come from the selected project. Encode only opaque references.
  if (!/^[0-9a-f-]{36}$/.test(projectId) || !/^[0-9a-f]{64}$/.test(sourceHash))
    return;
  const html = template.replace(
    "__PHOTO_ACCOUNT_INVITATION__",
    JSON.stringify({ projectId, sourceHash }),
  );
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "contar-un-recuerdo-" + sourceHash.slice(0, 8) + ".html";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function PhotoAccountsPanel({
  projectId,
  sourceHash,
  number,
  historical = false,
  records,
  revision,
  hasOriginals,
  busy,
  edit,
}: {
  projectId: string;
  sourceHash: string;
  number: number;
  historical?: boolean;
  records: readonly PhotoAccountRecord[];
  revision: number;
  hasOriginals: boolean;
  busy: boolean;
  edit: (
    action: YearUpdate["action"],
    success: string,
    expectedRevision: number,
  ) => Promise<boolean>;
}) {
  const [review, setReview] = useState<Review>();
  const [approved, approve] = useState(false);
  const [error, warn] = useState("");
  const [notice, tell] = useState("");
  const [removal, withdraw] = useState<{
    account: PhotoAccount;
    revision: number;
  }>();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const accounts = records.filter(
    (r): r is PhotoAccount => !("withdrawn" in r),
  );
  function reset() {
    generation.current++;
    setReview(undefined);
    withdraw(undefined);
    approve(false);
    warn("");
    tell("");
    if (input.current) input.current.value = "";
  }
  async function open(file?: File) {
    reset();
    if (!file) return;
    const started = generation.current;
    try {
      if (file.size > photoSlipBytes)
        throw Error("La ficha es demasiado grande. Elige el JSON recibido.");
      const slip = readPhotoSlip(await file.text());
      if (slip.sourceHash !== sourceHash)
        throw Error(
          "La ficha corresponde a otra foto. Ábrela junto a su original.",
        );
      let author, text;
      if (slip.format === "heirloom-photo-account") {
        if (slip.projectId !== projectId)
          throw Error(
            "La ficha pertenece a otro proyecto. Si recuperaste una copia, envía una nueva invitación desde aquí.",
          );
        if (!hasOriginals)
          throw Error(
            "Para aceptar un relato nuevo se necesita la foto original.",
          );
        const existing = records.find((r) => r.id === slip.id);
        if (existing) {
          if ("withdrawn" in existing) {
            if (started === generation.current)
              tell("El relato ya se retiró de este proyecto.");
            return;
          }
          if (existing.author === slip.author && existing.text === slip.text) {
            if (started === generation.current)
              tell("Este relato ya está guardado.");
            return;
          }
          throw Error(
            "Esta ficha difiere del relato guardado. Consulta a quien lo contó.",
          );
        }
        ({ author, text } = slip);
      } else {
        const digest = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(slip.key),
        );
        const id = Array.from(new Uint8Array(digest), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
        const account = records.find((r) => r.id === id);
        if (!account) {
          if (historical)
            throw Error(
              "Esta retirada no corresponde a un relato de esta foto anterior.",
            );
          if (started === generation.current)
            setReview({
              revision,
              slip,
              author: id.slice(0, 8),
              text: "",
              beforeArrival: true,
            });
          return;
        }
        if ("withdrawn" in account) {
          if (started === generation.current)
            tell("El relato ya se retiró de este proyecto.");
          return;
        }
        ({ author, text } = account);
      }
      if (started === generation.current)
        setReview({ revision, slip, author, text });
    } catch (e) {
      if (started === generation.current)
        warn(e instanceof Error ? e.message : "No se pudo leer la ficha.");
    }
  }
  const withdrawing = review?.slip.format === "heirloom-photo-withdrawal";
  return (
    <section
      className="photoAccounts"
      aria-label={
        historical
          ? `Relatos de la foto anterior ${number}`
          : `Relatos privados de la foto ${number}`
      }
    >
      <h4>
        {historical ? "Foto anterior " + number : "Relatos sobre esta foto"}
      </h4>
      {records.length > 0 && accounts.length === 0 && (
        <p>Los relatos de esta foto se retiraron de este proyecto.</p>
      )}
      {accounts.map((account) => (
        <blockquote key={account.id}>
          <p>{account.text}</p>
          <footer>Relato de {account.author}</footer>
          {removal?.account.id === account.id ? (
            <div>
              <p>
                Se retirarán el nombre y las palabras de este proyecto.{" "}
                {backupWarning}
              </p>
              <button
                type="button"
                disabled={busy || removal.revision !== revision}
                onClick={async () => {
                  if (
                    await edit(
                      {
                        kind: "withdraw-photo-account",
                        id: account.id,
                        sourceHash,
                      },
                      "Relato retirado de este proyecto.",
                      removal.revision,
                    )
                  )
                    reset();
                }}
              >
                Confirmar la retirada
              </button>
              <button type="button" disabled={busy} onClick={reset}>
                Cancelar
              </button>
            </div>
          ) : (
            <button
              className="accountWithdrawal"
              type="button"
              disabled={busy}
              onClick={() => {
                reset();
                withdraw({ account, revision });
              }}
            >
              Retirar el relato de {account.author}
            </button>
          )}
        </blockquote>
      ))}
      {hasOriginals && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => downloadInvitation(projectId, sourceHash)}
          >
            Descargar invitación para esta foto
          </button>
        </>
      )}
      {(hasOriginals || records.length > 0) && (
        <>
          <input
            ref={input}
            type="file"
            accept=".json"
            hidden
            aria-label="Ficha de relato o retirada"
            onChange={(e) => void open(e.target.files?.[0])}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            Revisar una ficha recibida
          </button>
        </>
      )}
      {review && (
        <fieldset disabled={busy}>
          <legend>
            {withdrawing ? "Petición de retirada" : "Relato recibido"} ·{" "}
            {review.author}
          </legend>
          {review.beforeArrival ? (
            <p>
              Este relato aún no está guardado. Comprueba con quien te envió la
              ficha que el código coincide. Si confirmas, guardaremos solo la
              referencia para que el relato no se incorpore si llega después.
            </p>
          ) : (
            <p>{review.text}</p>
          )}
          {withdrawing && !review.beforeArrival && (
            <small>{backupWarning}</small>
          )}
          {!withdrawing && (
            <small>
              Confirma con quien te entregó la ficha que reconoce estas
              palabras.
            </small>
          )}
          <label className="familyChoice">
            <input
              type="checkbox"
              checked={approved}
              onChange={(e) => approve(e.target.checked)}
            />
            {review.beforeArrival
              ? "He confirmado el código y quiero registrar la retirada"
              : withdrawing
                ? "Retirar estas palabras de este proyecto"
                : "Guardar este relato en el proyecto privado"}
          </label>
          <button
            type="button"
            disabled={!approved || review.revision !== revision}
            onClick={async () => {
              if (
                await edit(
                  {
                    kind: "photo-slip",
                    slip: review.slip,
                    ...(review.beforeArrival
                      ? { beforeArrival: true as const }
                      : {}),
                  },
                  review.beforeArrival
                    ? "Retirada registrada para este proyecto."
                    : withdrawing
                      ? "Relato retirado de este proyecto."
                      : "Relato guardado.",
                  review.revision,
                )
              )
                reset();
            }}
          >
            {withdrawing ? "Confirmar la retirada" : "Aceptar el relato"}
          </button>
          <button type="button" onClick={reset}>
            Cancelar revisión
          </button>
        </fieldset>
      )}
      {((review && review.revision !== revision) ||
        (removal && removal.revision !== revision)) && (
        <p role="status">
          Las notas cambiaron. Cancela y vuelve a revisar el relato.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <small role="status">{notice}</small>}
    </section>
  );
}
