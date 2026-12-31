import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, FileJson, Images, KeyRound, Sparkles } from "lucide-react";
import {
  configured,
  type GoogleAction,
  type GoogleSource,
  type GoogleStatus,
} from "./schemas/google";
import { googleAction } from "./server/functions/api";
import { chatSettings } from "./server/functions/assistant";
import { agentModels } from "./agent/types";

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
  const keys = useQuery({
    queryKey: ["agentKeys"],
    queryFn: () => chatSettings(),
    retry: false,
  });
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
      await Promise.all([
        query.invalidateQueries({ queryKey: ["library"] }),
        query.invalidateQueries({ queryKey: ["agentKeys"] }),
      ]);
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
  function feedback(name: "Photos" | "Gemini" | "AgentGoogle" | "AgentOpenAI") {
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
      <section aria-label="Claves del director">
        <h3>
          <KeyRound /> Director por chat
        </h3>
        <p>
          Funciona en local sin clave. Para conversar con otro modelo puedes
          guardar una clave propia por proveedor. Estas claves solo se usan en
          el chat.
        </p>
        {keys.isPending && <p role="status">Comprobando las conexiones…</p>}
        {keys.isError && (
          <button type="button" onClick={() => void keys.refetch()}>
            Volver a comprobar las claves
          </button>
        )}
        {(["gemini", "openai"] as const).map((provider) => {
          const source = keys.data?.[provider];
          if (!source) return null;
          const gem = provider === "gemini";
          const label = gem ? "Gemini" : "OpenAI";
          return (
            <div
              className="agentKey"
              key={provider}
              role="group"
              aria-label={"Director con " + label}
            >
              <div className="row">
                <strong>{label}</strong>
                <span data-ready={configured(source)}>
                  {source === "environment"
                    ? "Clave del entorno"
                    : sourceName[source]}
                </span>
              </div>
              <small>{agentModels[provider]}</small>
              {editable(source) && (
                <div className="actions">
                  <button
                    type="button"
                    disabled={!!pending}
                    onClick={() =>
                      act(gem ? "setAgentGoogle" : "setAgentOpenAI")
                    }
                  >
                    {source === "keychain"
                      ? "Cambiar clave de "
                      : "Guardar clave de "}
                    {label}
                  </button>
                  {source === "keychain" && (
                    <button
                      type="button"
                      disabled={!!pending}
                      className="remove"
                      onClick={() =>
                        act(gem ? "removeAgentGoogle" : "removeAgentOpenAI")
                      }
                    >
                      Quitar
                    </button>
                  )}
                </div>
              )}
              {source === "locked" && (
                <small>Desbloquea el Llavero para acceder a esta clave.</small>
              )}
              {(!status.mac || source === "environment") && (
                <p>
                  Configura{" "}
                  <code>HEIRLOOM_AGENT_{provider.toUpperCase()}_API_KEY</code>{" "}
                  en <code>.env</code> y reinicia el estudio para aplicar
                  cambios.
                </p>
              )}
              {gem && configured(gemini) && (
                <small>
                  También puedes autorizar la clave de análisis de Gemini al
                  abrir el chat.
                </small>
              )}
              {feedback(gem ? "AgentGoogle" : "AgentOpenAI")}
            </div>
          );
        })}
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
