import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, FileJson, Images, KeyRound, Sparkles } from "lucide-react";
import {
  configured,
  type GoogleAction,
  type GoogleSource,
  type GoogleStatus,
} from "./schemas/google";
import { googleAction } from "./server/functions/api";

const sourceName: Record<GoogleSource, string> = {
  missing: "Sin configurar",
  keychain: "En el Llavero",
  environment: "En el entorno",
  locked: "Llavero no disponible",
  incomplete: "Datos incompletos",
};

export function GoogleConnections({
  status,
  pending,
  setPending,
}: {
  status: GoogleStatus;
  pending?: GoogleAction;
  setPending: (action?: GoogleAction) => void;
}) {
  const query = useQueryClient();
  const [result, setResult] = useState<{
    action: GoogleAction;
    ok: boolean;
    message: string;
  }>();
  const verified = result?.action === "testGemini" && result.ok;
  const editable = (source: GoogleSource) =>
    status.mac && (source === "missing" || source === "keychain");
  async function act(action: GoogleAction) {
    if (pending) return;
    setResult(undefined);
    setPending(action);
    try {
      const outcome = await googleAction({ data: action });
      await query.invalidateQueries({ queryKey: ["library"] });
      setResult({ action, ...outcome });
    } catch {
      setResult({
        action,
        ok: false,
        message: "No se pudo contactar con el estudio local. Vuelve a abrirlo.",
      });
    } finally {
      setPending();
    }
  }
  function feedback(name: "Photos" | "Gemini") {
    if (pending?.endsWith(name))
      return (
        <p role="status">
          {pending === "testGemini"
            ? "Probando imagen, audio y montaje…"
            : "Continúa en la ventana de macOS…"}
        </p>
      );
    if (!result?.action.endsWith(name)) return null;
    return <p role={result.ok ? "status" : "alert"}>{result.message}</p>;
  }
  const { photos, gemini, models } = status;
  return (
    <div className="connections">
      <h2>Conexiones</h2>
      <p>Elige qué servicios usar. El montaje manual funciona sin cuentas.</p>
      <section aria-label="Google Fotos">
        <div className="row">
          <h3>
            <Images /> Google Fotos
          </h3>
          <span data-ready={configured(photos)}>{sourceName[photos]}</span>
        </div>
        {configured(photos) ? (
          <p>
            Cliente {status.kind === "installed" ? "de escritorio" : "web"}. En{" "}
            <b>Nuevo proyecto</b> autoriza la selección que quieres copiar a tu
            Mac.
          </p>
        ) : (
          <p>
            Activa{" "}
            <a
              href="https://console.cloud.google.com/apis/library/photospicker.googleapis.com"
              target="_blank"
              rel="noreferrer"
            >
              Photos Picker API
            </a>
            , añade tu cuenta de prueba y descarga el JSON de un{" "}
            <a
              href="https://console.cloud.google.com/auth/clients"
              target="_blank"
              rel="noreferrer"
            >
              cliente de escritorio
            </a>
            .
          </p>
        )}
        {editable(photos) && (
          <div className="actions">
            <button
              type="button"
              disabled={!!pending}
              onClick={() => act("setPhotos")}
            >
              <FileJson />
              {photos === "keychain" ? "Cambiar JSON" : "Elegir JSON de Google"}
            </button>
            {photos === "keychain" && (
              <button
                className="remove"
                type="button"
                disabled={!!pending}
                onClick={() => act("removePhotos")}
              >
                Quitar
              </button>
            )}
          </div>
        )}
        {photos === "incomplete" && (
          <p role="alert">
            Completa el cliente OAuth en el entorno o borra sus variables y
            reinicia.
          </p>
        )}
        {status.kind !== "installed" && (
          <details>
            <summary>Retorno para clientes web</summary>
            <code>{status.redirect}</code>
          </details>
        )}
        {feedback("Photos")}
      </section>
      <section aria-label="Gemini">
        <div className="row">
          <h3>
            <Sparkles /> Gemini
          </h3>
          <span data-ready={configured(gemini)}>
            {verified ? (
              <>
                <Check size={14} />
                Probado
              </>
            ) : (
              sourceName[gemini]
            )}
          </span>
        </div>
        {configured(gemini) ? (
          <p>
            La prueba envía un cuadro de color, un segundo de silencio y un
            guion ficticio. Son hasta tres solicitudes con posible coste.
          </p>
        ) : (
          <p>
            Crea una clave de Gemini API en{" "}
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
            >
              Google AI Studio
            </a>{" "}
            para analizar imágenes y conversaciones y proponer cortes.
          </p>
        )}
        <div className="actions">
          {configured(gemini) && (
            <button
              type="button"
              className="primary"
              disabled={!!pending}
              onClick={() => act("testGemini")}
            >
              Probar Gemini
            </button>
          )}
          {editable(gemini) && (
            <button
              type="button"
              disabled={!!pending}
              onClick={() => act("setGemini")}
            >
              <KeyRound />
              {gemini === "keychain"
                ? "Cambiar clave"
                : "Guardar clave en el Llavero"}
            </button>
          )}
          {gemini === "keychain" && (
            <button
              className="remove"
              type="button"
              disabled={!!pending}
              onClick={() => act("removeGemini")}
            >
              Quitar
            </button>
          )}
        </div>
        {feedback("Gemini")}
        <details>
          <summary>Modelos y privacidad</summary>
          <p>
            Imagen · {models.vision}
            <br />
            Audio · {models.audio}
            <br />
            Montaje · {models.director}
          </p>
          {status.migratedModels && (
            <p>
              Tu configuración incluye modelos 2.5 retirados. Heirloom usa los{" "}
              <a
                href="https://ai.google.dev/gemini-api/docs/deprecations"
                target="_blank"
                rel="noreferrer"
              >
                reemplazos de Google
              </a>{" "}
              que aparecen arriba. Tu archivo de configuración se conserva.
            </p>
          )}
          <p>
            Para material privado y de Google Fotos, usa un proyecto que excluya
            el entrenamiento con tus datos. Revisa las{" "}
            <a
              href="https://ai.google.dev/gemini-api/terms"
              target="_blank"
              rel="noreferrer"
            >
              condiciones de Gemini
            </a>{" "}
            antes de autorizar el análisis.
          </p>
        </details>
      </section>
      <footer>
        {photos === "locked" || gemini === "locked"
          ? "Desbloquea el Llavero del Mac y vuelve a abrir el estudio."
          : !status.mac || photos === "environment" || gemini === "environment"
            ? "Las variables del entorno se actualizan al reiniciar Heirloom."
            : "Las credenciales se guardan en el Llavero de tu Mac."}{" "}
        <a
          href="https://github.com/computindev/heirloom-studio/blob/main/docs/google-fotos.md"
          target="_blank"
          rel="noreferrer"
        >
          Guía de configuración ↗
        </a>
      </footer>
    </div>
  );
}
