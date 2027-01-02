import { readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createServer as createTLS } from "node:https";
import { isIPv4 } from "node:net";
import { join, resolve, sep } from "node:path";
import { once } from "node:events";
import { Schema as S } from "effect";
import { bundle } from "./assets";
import {
  CaptionReviewChanged,
  ownerAction,
  remoteAction,
  type Dashboard,
} from "./contract";
import {
  day,
  guestSetupSeconds,
  House,
  ReplayRevisionChanged,
  replayGrant,
  secret,
} from "./house";
import { localDirectory, receivingShelf, receive } from "./viewing-copy";
import { libraryProof, ownerAddress, port, studioPath } from "./ports";
import { Streams } from "./stream";
import type { Relay } from "./relay";

const decodeOwner = S.decodeUnknownSync(ownerAction, {
  onExcessProperty: "error",
});
const decodeRemote = S.decodeUnknownSync(remoteAction, {
  onExcessProperty: "error",
});

export function privateAddress(ip: string) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
}
async function payload(req: IncomingMessage, origin: string): Promise<unknown> {
  if (
    req.method !== "POST" ||
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/json"
  )
    throw Error();
  let data = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    data += chunk;
    if (data.length > 4096) throw Error();
  }
  return JSON.parse(data);
}
function json(res: ServerResponse, data: unknown) {
  res
    .writeHead(200, { "Content-Type": "application/json" })
    .end(JSON.stringify(data));
}

export async function start(
  source?: { home: string; shelf?: string } | { relay: Relay },
) {
  const relay = source && "relay" in source ? source.relay : undefined;
  const receiving = source && "home" in source ? source : undefined;
  // Studio's library module opens jobs.sqlite as soon as it is evaluated.
  // A viewing-only household must never initialize that library.
  const studio = source ? undefined : await import("./library");
  const home =
    studio?.studioRoot ??
    relay?.home ??
    (await localDirectory(resolve(receiving!.home)));
  let shelf: string | undefined;
  if (receiving) {
    const path = receiving.shelf
      ? resolve(receiving.shelf)
      : join(home, "Películas recibidas");
    try {
      shelf = await localDirectory(path, !receiving.shelf);
    } catch (error) {
      if (
        !receiving.shelf ||
        (error as NodeJS.ErrnoException).code !== "ENOENT"
      )
        throw error;
      // Already granted films also work after restarting with the USB unplugged.
      shelf = path;
    }
    const state = join(home, ".pantallas");
    if (
      shelf === state ||
      state.startsWith(join(shelf, sep)) ||
      shelf.startsWith(join(state, sep))
    )
      throw Error();
  }
  const session = secret(),
    path = studioPath(session);
  const proof = studio && libraryProof(home, session);
  let ready = false;
  const manager = ownerAddress(),
    ownerPort = Number(new URL(manager).port),
    receiverPort = port(process.env.TV_PORT, 3221);
  const lan = process.env.TV_LAN_IPV4;
  if (lan && (relay || !privateAddress(lan))) throw Error();
  const tls = lan
    ? {
        cert: readFileSync(process.env.TV_CERT!),
        key: readFileSync(process.env.TV_KEY!),
      }
    : null;
  const address =
    (lan ? "https://" + lan : "http://localhost") + ":" + receiverPort;
  const owner = await bundle("owner"),
    receiver = await bundle("receiver");
  const house =
      relay?.openHouse() ??
      new House(
        join(home, receiving ? ".pantallas" : ".television"),
        Date.now,
        undefined,
        studio ? new studio.StudioPairs(home) : undefined,
      ),
    streams = new Streams(house, studio?.delivery, relay);
  let publishing:
    | {
        controller: AbortController;
        finished: Promise<void>;
        preparing?: Dashboard["preparing"];
      }
    | undefined;

  function interrupt() {
    streams.interrupt();
    if (!publishing?.preparing?.screen) return;
    try {
      house.screen(publishing.preparing.screen);
    } catch {
      publishing.controller.abort();
    }
  }

  async function manage(req: IncomingMessage, res: ServerResponse) {
    const input = decodeOwner(await payload(req, manager));
    switch (input.action) {
      case "list": {
        const data: Dashboard = {
          address,
          ...house.dashboard(),
          candidates: studio?.candidates() ?? [],
          ...(studio ? { outbox: studio.outbox } : {}),
          ...(relay ? { shelf: relay.shelf } : {}),
          ...(shelf
            ? {
                shelf: {
                  ...(await receivingShelf(shelf)).summary,
                  ...(receiving?.shelf ? { external: true as const } : {}),
                },
              }
            : {}),
          ...(publishing?.preparing ? { preparing: publishing.preparing } : {}),
        };
        return json(res, data);
      }
      case "review-captions":
        if (!studio) throw Error();
        return json(res, await studio.reviewCaptions(input));
      case "approve":
        return json(res, {
          id: house.approve(input.code, input.name, input.guest),
        });
      case "show-pair":
        if (!studio) throw Error();
        house.showPair(input.screen, input.choice, input.title);
        break;
      case "revoke":
        house.revoke(input.screen);
        break;
      case "withdraw":
        house.withdraw(input.screen, input.film);
        break;
      case "voice-replay": {
        if (!studio) throw Error();
        let replay = null;
        if (input.replay) {
          const grant = replayGrant(
            house.screen(input.screen),
            input.film,
            input.replayRevision,
          );
          const check = await studio.verifyVoiceReplay(grant, input.replay);
          replay = check();
        }
        // The exact grant and its owner revision must still match after hashing.
        house.voiceReplay(
          input.screen,
          input.film,
          replay,
          input.replayRevision,
        );
        break;
      }
      case "entrust":
      case "admit":
      case "preview":
      case "publish": {
        const controller = new AbortController();
        res.once("close", () => controller.abort());
        // Switching editions cancels the old thumbnail request in the browser.
        // Wait for its FFmpeg cleanup before starting the newly selected one.
        while (publishing && !publishing.preparing) {
          await publishing.finished;
          controller.signal.throwIfAborted();
        }
        if (publishing) throw Error();
        let finish!: () => void;
        const finished = new Promise<void>((resolve) => {
          finish = resolve;
        });
        publishing = { controller, finished };
        try {
          if (input.action === "admit") {
            const screen = house.screen(input.screen);
            if (screen.grants.some((g) => g.project === input.copy))
              throw Error();
            publishing.preparing = {
              screen: screen.id,
              quality: "original",
              done: 0,
              frames: 0,
            };
            const expires = Math.min(
              screen.expires,
              Date.now() + input.days * day,
            );
            if (relay) {
              house.publish(
                input.screen,
                relay.grant(input.copy, input.manifest, expires),
              );
              break;
            }
            if (!shelf) throw Error();
            const item = (await receivingShelf(shelf)).packages.get(input.copy);
            if (!item || item.manifest !== input.manifest) throw Error();
            const grant = await receive(
              house.root,
              item,
              expires,
              controller.signal,
            );
            house.publish(input.screen, grant);
            break;
          }
          if (!studio) throw Error();
          if (input.action === "preview")
            return json(
              res,
              await studio.preview(house.root, input, controller.signal),
            );
          const job = (publishing.preparing = {
            screen: input.action === "publish" ? input.screen : undefined,
            quality: input.quality ?? "original",
            done: 0,
            frames: 0,
          });
          const notify = (done: number, frames: number) => {
            job.done = done;
            job.frames = frames;
          };
          if (input.action === "entrust")
            return json(
              res,
              await studio.entrust(
                house.root,
                input,
                controller.signal,
                notify,
              ),
            );
          const expires = Math.min(
            house.canPublish(input.screen, input).expires,
            Date.now() + input.days * day,
          );
          const grant = await studio.prepare(
            house.root,
            input,
            expires,
            controller.signal,
            notify,
          );
          house.publish(input.screen, grant);
        } finally {
          publishing = undefined;
          finish();
        }
        break;
      }
    }
    interrupt();
    json(res, {});
  }

  async function watch(req: IncomingMessage, res: ServerResponse) {
    const token =
      /(?:^|;\s*)heirloom_tv=([a-f0-9]{64})(?:;|$)/.exec(
        req.headers.cookie ?? "",
      )?.[1] ?? "";
    if (req.method === "GET" || req.method === "HEAD")
      return streams.send(req, res, token);
    if (req.url !== "/watch/remote") throw Error();
    const input = decodeRemote(await payload(req, address));
    const cookie = (value: string, age?: number) =>
      res.setHeader(
        "Set-Cookie",
        "heirloom_tv=" +
          value +
          "; Path=/watch/; HttpOnly; SameSite=Strict" +
          (tls ? "; Secure" : "") +
          (age === undefined ? "" : "; Max-Age=" + age),
      );
    if (input.action === "request")
      return json(res, { code: house.request(input.nonce) });
    if (input.action === "session") {
      const key = house.known(token) ? token : secret();
      const data = house.session(key);
      cookie(
        key,
        data.state === "pair"
          ? // An owner can approve in the last second of a pairing code.
            // Retain the browser key through setup. The code still expires in House.
            data.seconds + guestSetupSeconds
          : data.guest
            ? undefined
            : 365 * 86400,
      );
      return json(res, data);
    }
    const screen = house.authenticate(token);
    if (input.action === "progress") {
      if (!screen) throw Error();
      house.progress(screen.id, input.film, input.position, input.order);
    } else {
      // Retrying after a lost acknowledgement or an expired lease is safe.
      if (screen) {
        house.revoke(screen.id);
        interrupt();
      }
      cookie("", 0);
    }
    json(res, {});
  }

  function listener(
    origin: string,
    assets: Awaited<ReturnType<typeof bundle>>,
  ) {
    const authority = new URL(origin).host,
      local = origin === manager;
    return async (req: IncomingMessage, res: ServerResponse) => {
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none';" +
          (local ? " img-src 'self' data:" : ""),
      );
      res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      try {
        if (!ready || req.headers.host !== authority || !req.url) throw Error();
        if (!local && lan && !privateAddress(req.socket.remoteAddress ?? ""))
          throw Error();
        if (req.url === "/favicon.ico") return res.writeHead(204).end();
        if (local && req.method === "HEAD" && req.url === "/")
          return res
            .writeHead(204, {
              "X-Heirloom-TV": studio ? "owner" : relay ? "relay" : "household",
              ...(proof
                ? { "X-Heirloom-Session": session, "X-Heirloom-Library": proof }
                : {}),
            })
            .end();
        // A link or tab from Studio belongs to one verified service run.
        // A different process taking these ports cannot inherit its controls.
        if (
          local &&
          req.method === "GET" &&
          req.url.startsWith("/studio/") &&
          (!studio || req.url !== path)
        )
          return res
            .writeHead(409, { "Content-Type": "text/plain; charset=utf-8" })
            .end(
              "Heirloom TV ha cambiado. Vuelve a abrir Gestionar pantallas desde Studio.",
            );
        const asset = assets.get(
          local && studio && req.url === path ? "/" : req.url,
        );
        if (req.method === "GET" && asset)
          return res
            .writeHead(200, { "Content-Type": asset.type })
            .end(asset.body);
        if (
          req.headers["sec-fetch-site"] &&
          req.headers["sec-fetch-site"] !== "same-origin"
        )
          throw Error();
        if (req.headers.origin && req.headers.origin !== origin) throw Error();
        if (
          local &&
          (req.url === "/manage" || (studio && req.url === path + "manage"))
        )
          await manage(req, res);
        else if (!local && req.url.startsWith("/watch/")) await watch(req, res);
        else throw Error();
      } catch (error) {
        if (res.headersSent) res.destroy();
        else
          res
            .writeHead(
              local &&
                (error instanceof CaptionReviewChanged ||
                  error instanceof ReplayRevisionChanged)
                ? 409
                : 404,
            )
            .end();
      }
    };
  }

  const handle = listener(address, receiver);
  const screen = tls ? createTLS(tls, handle) : createServer(handle);
  const admin = createServer(listener(manager, owner));
  try {
    admin.listen(ownerPort, "127.0.0.1");
    await once(admin, "listening");
    screen.listen(receiverPort, lan || "127.0.0.1");
    await once(screen, "listening");
    ready = true;
  } catch (error) {
    admin.close();
    screen.close();
    house.close();
    throw error;
  }
  const cleanup = setInterval(() => {
    interrupt();
    try {
      house.cleanup();
    } catch {
      // Access is already denied by timestamp. Stop rather than continue
      // serving with an unavailable permission store.
      console.error(
        "No se pudieron guardar los permisos de TV. Revisa el almacenamiento local.",
      );
      close();
      process.exitCode = 1;
    }
  }, 1000);
  let closed = false;
  return { manager, address, close };
  function close() {
    if (closed) return;
    closed = true;
    publishing?.controller.abort();
    clearInterval(cleanup);
    for (const server of [admin, screen]) {
      server.close();
      server.closeAllConnections();
    }
    house.close();
  }
}
