import { randomBytes, createHash } from "node:crypto";
import { local, photosRedirect as redirect } from "./local.server";
import { photosSetting, type PhotosClient } from "../google/credentials";
import { openLoopback } from "../google/loopback";
import {
  PickerError,
  openPicker,
  readPicker,
  deletePicker,
  importSelection,
  type Session,
} from "./picker.server";

const scope =
  "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};
const ttl = 30 * 60 * 1000;
const random = () => randomBytes(32).toString("base64url");
const message = (e: unknown) =>
  e instanceof PickerError
    ? e.message
    : "No se pudo importar la selección. Comprueba la conexión, el espacio libre y los permisos.";

class Selection {
  verifier = random();
  id = random();
  token = "";
  session = "";
  step = "authorize";
  next = 0;
  deadline = Date.now() + ttl;
  progress = "Esperando tu autorización…";
  result?: Awaited<ReturnType<typeof importSelection>>;
  controller = new AbortController();
  timer = setTimeout(() => this.close(), ttl).unref();
  // Browser binding and the public PKCE challenge must be independent.
  readonly binding = random();
  loopback?: Awaited<ReturnType<typeof openLoopback>>;
  constructor(
    readonly redirect: string,
    public client?: PhotosClient,
  ) {}
  get oauthRedirect() {
    return this.loopback?.uri ?? this.redirect;
  }
  stopAuth() {
    this.client = undefined;
    this.loopback?.close();
    this.loopback = undefined;
    this.verifier = "";
  }
  release() {
    if (this.session && this.token) void deletePicker(this.session, this.token);
    this.stopAuth();
    this.token = this.session = "";
  }
  close() {
    sessions.delete(this.id);
    clearTimeout(this.timer);
    this.controller.abort();
    this.release();
  }
  fail(e: unknown) {
    this.step = "error";
    this.progress = message(e);
    this.release();
  }
  waitForPick(s: Session) {
    const ms = (value: string | undefined, fallback: number) =>
      value && /^\d+(\.\d+)?s$/.test(value)
        ? Math.ceil(1000 * parseFloat(value))
        : fallback;
    this.next =
      Date.now() + Math.max(1000, ms(s.pollingConfig?.pollInterval, 5000));
    this.deadline = Math.min(
      this.deadline,
      Date.now() + ms(s.pollingConfig?.timeoutIn, ttl),
      s.expireTime ? Date.parse(s.expireTime) : Infinity,
    );
    this.step = "select";
    this.progress = "Selecciona tus recuerdos en Google Fotos y pulsa Listo.";
  }
  async check() {
    if (Date.now() >= this.deadline)
      throw new PickerError(
        "La selección caducó. Vuelve a abrir Google Fotos.",
      );
    if (this.step !== "select" || this.next > Date.now()) return;
    this.step = "checking";
    const s = await readPicker(
      this.session,
      this.token,
      AbortSignal.any([this.controller.signal, AbortSignal.timeout(20000)]),
    );
    this.controller.signal.throwIfAborted();
    if (!s.mediaItemsSet) {
      this.waitForPick(s);
      return;
    }
    this.step = "copy";
    this.progress = "Preparando la copia local…";
    void importSelection(
      this.session,
      this.token,
      this.controller.signal,
      (text) => {
        this.progress = text;
      },
    )
      .then((result) => {
        this.result = result;
        this.step = "done";
        this.release();
      })
      .catch((e) => this.fail(e));
  }
}
const sessions = new Map<string, Selection>();

const cookie = (s: Selection) => "heirloom_" + s.id + "=" + s.binding;
function browser(req: Request, s: Selection) {
  return (
    redirect(req) === s.redirect &&
    req.headers.get("cookie")?.split(/;\s*/).includes(cookie(s))
  );
}

// Only this redirect is cross-site. Bind it to the nonce, loopback origin and
// browser that initiated the flow before exchanging the one-time code.
export async function callback(req: Request) {
  const params = new URL(req.url).searchParams;
  const s = sessions.get(params.get("state") ?? "");
  const fail = () =>
    new Response("Vuelve a Heirloom Studio para revisar la selección.", {
      status: 400,
      headers,
    });
  if (!s || s.step !== "authorize" || !browser(req, s)) return fail();
  const code = s.loopback
    ? s.loopback.result(params.get("ticket"))
    : params.has("error")
      ? null
      : params.get("code");
  if (code === undefined || !s.client) return fail();
  s.step = "connecting";
  try {
    if (!code)
      throw new PickerError(
        "No se autorizó la importación desde Google Fotos.",
      );
    const signal = AbortSignal.any([
      s.controller.signal,
      AbortSignal.timeout(30000),
    ]);
    const token = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "error",
      signal,
      body: new URLSearchParams({
        client_id: s.client.clientId,
        ...(s.client.secret ? { client_secret: s.client.secret } : {}),
        redirect_uri: s.oauthRedirect,
        code,
        code_verifier: s.verifier,
        grant_type: "authorization_code",
      }),
    });
    s.stopAuth();
    if (!token.ok)
      throw new PickerError(
        "Google rechazó la conexión. Revisa las credenciales OAuth y la URL de redirección.",
      );
    const data = (await token.json()) as {
      access_token?: string;
      scope?: string;
    };
    if (data.scope && !data.scope.split(" ").includes(scope))
      throw new PickerError(
        "No se concedió el permiso de selección de Google Fotos.",
      );
    signal.throwIfAborted();
    if (!data.access_token) throw Error();
    s.token = data.access_token;
    const picker = await openPicker(s.token, signal);
    s.session = picker.id;
    signal.throwIfAborted();
    const location = new URL(picker.pickerUri);
    if (!s.session || location.origin !== "https://photos.google.com")
      throw Error();
    location.pathname = location.pathname.replace(/\/$/, "") + "/autoclose";
    s.waitForPick(picker);
    return new Response(null, {
      status: 303,
      headers: { ...headers, Location: location.href },
    });
  } catch (e) {
    s.fail(e);
    return fail();
  }
}

export async function photos(req: Request) {
  try {
    local(req);
  } catch {
    return new Response(null, { status: 403 });
  }
  if (
    req.headers.get("x-heirloom-import") !== "1" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return new Response(null, { status: 403 });
  const json = (value: unknown) => Response.json(value, { headers });
  const { action, id } = (await req.json().catch(() => null)) ?? {};
  if (action === "start") {
    const { value: client, source } = photosSetting();
    if (!client)
      return json({
        error:
          source === "locked"
            ? "Desbloquea el Llavero de tu Mac y vuelve a intentarlo."
            : "Configura el cliente de Google Fotos en Conexiones.",
      });
    const target = redirect(req);
    if (client.redirects && !client.redirects.includes(target))
      return json({
        error:
          "Añade " +
          target +
          " al cliente web y vuelve a elegir el JSON en Conexiones.",
      });
    if (sessions.size >= 10)
      return json({
        error:
          "Hay demasiadas selecciones abiertas. Cierra una e inténtalo de nuevo.",
      });
    const s = new Selection(target, client);
    sessions.set(s.id, s);
    if (client.kind === "installed") {
      try {
        s.loopback = await openLoopback(s.id, target);
      } catch {
        s.close();
        return json({
          error:
            "No se pudo abrir el puerto local de Google Fotos. Vuelve a intentarlo.",
        });
      }
    }
    const query = new URLSearchParams({
      client_id: client.clientId,
      scope,
      state: s.id,
      response_type: "code",
      redirect_uri: s.oauthRedirect,
      access_type: "online",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256")
        .update(s.verifier)
        .digest("base64url"),
    });
    return Response.json(
      {
        id: s.id,
        url: "https://accounts.google.com/o/oauth2/v2/auth?" + query,
      },
      {
        headers: {
          ...headers,
          "Set-Cookie":
            cookie(s) +
            "; HttpOnly; SameSite=Lax; Path=/api/google-photos; Max-Age=1800",
        },
      },
    );
  }
  const s = sessions.get(id);
  if (!s || !browser(req, s))
    return json({ error: "La conexión caducó. Vuelve a intentarlo." });
  if (action === "cancel" && s.step !== "done") {
    s.close();
    return json({ cancelled: true });
  }
  if (action !== "status" && action !== "cancel")
    return new Response(null, { status: 400 });
  if (s.step === "select") await s.check().catch((e) => s.fail(e));
  if (s.step === "done" || s.step === "error") {
    s.close();
    return json(s.result ?? { error: s.progress });
  }
  return json({ message: s.progress, authorizing: s.step === "authorize" });
}
