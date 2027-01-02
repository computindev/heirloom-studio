import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { delivery } from "../server/media/delivery";
import type { House } from "./house";
import type { Relay } from "./relay";

export function range(header: string | undefined, size: number) {
  if (header === undefined) return { start: 0, end: size - 1 };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!m || (!m[1] && !m[2])) return;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  if (start > end || start >= size) return;
  return { start, end };
}

export class Streams {
  private active = new Map<ServerResponse, { screen: string; film: string }>();

  constructor(
    private house: House,
    private studioDelivery: typeof delivery | undefined,
    private relay?: Relay,
  ) {}

  interrupt() {
    for (const [res, { screen, film }] of this.active) {
      try {
        if (this.house.screen(screen).grants.some((g) => g.film.id === film))
          continue;
      } catch {
        /* Expired or removed. */
      }
      res.destroy();
    }
  }

  async send(req: IncomingMessage, res: ServerResponse, token: string) {
    const match =
      /^\/watch\/([a-f0-9-]+)\/(film\.mp4|[012]\.jpg|captions\.vtt)$/.exec(
        req.url!,
      );
    const screen = this.house.authenticate(token);
    if (!match || !screen) throw Error();
    const [, id, name] = match;
    const grant = screen.grants.find((g) => g.film.id === id);
    if (!grant) throw Error();
    const { film } = grant;
    if (
      (name === "captions.vtt" && !film.subtitles) ||
      (name.endsWith(".jpg") &&
        name !== `${film.cover}.jpg` &&
        !film.chapters.length)
    )
      throw Error();
    // The v1 file on disk has a historical name. It carries no language
    // information. The track's label comes from the approved edit.
    let file = this.relay
      ? this.relay.file(grant, name)
      : join(
          this.house.root,
          film.id,
          name === "captions.vtt" ? "es.vtt" : name,
        );
    if (name === "film.mp4" && this.studioDelivery) {
      // A grant can outlive Studio's source and the version that issued it.
      // Pin the bytes already entrusted to this screen, including light copies.
      const controller = new AbortController();
      const cancel = () => controller.abort();
      res.once("close", cancel);
      try {
        file = await this.studioDelivery(
          file,
          grant.rendition?.sha256 ?? grant.sha256,
          controller.signal,
        );
        controller.signal.throwIfAborted();
        if (
          !this.house.authenticate(token)?.grants.some((g) => g.film.id === id)
        )
          throw Error();
      } finally {
        res.off("close", cancel);
      }
    }
    const size = statSync(file).size;
    const bytes = range(req.headers.range, size);
    res.setHeader("Accept-Ranges", "bytes");
    if (!bytes) {
      res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
      return;
    }
    const { start, end } = bytes;
    if (req.headers.range)
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.writeHead(req.headers.range ? 206 : 200, {
      "Content-Type": name.endsWith(".mp4")
        ? "video/mp4"
        : name.endsWith(".jpg")
          ? "image/jpeg"
          : "text/vtt; charset=utf-8",
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD") return res.end();
    const stream = createReadStream(file, bytes);
    this.active.set(res, { screen: screen.id, film: id });
    res.once("close", () => {
      this.active.delete(res);
      stream.destroy();
    });
    stream.on("error", () => res.destroy()).pipe(res);
  }
}
