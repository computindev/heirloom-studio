import { createReadStream, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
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

// A fixed abstract gradient. No still or filename from either recording.
const neutralCover = Buffer.from(
  "/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYxLjE5LjEwMQD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABqAAACAwEBAAAAAAAAAAAAAAAEBQIBAwAHAQACAwEBAAAAAAAAAAAAAAAAAQQDAgUGEAABBQEBAQEBAAAAAAAAAAAABAMRAQIxIUFRMhEBAQACAwADAQAAAAAAAAAAAAEDAjERBDJBIRL/wAARCAAkAEADARIAAhIAAxIA/9oADAMBAAIRAxEAPwAs45Ad4B1W+kFd9LMUPEp9OzHp+wCrfTNXfSRi1PEhejflX6byBVOdMVd9L8WrWPhE9G6vN8gap+JB1mr9NBmQ9WLyqL6Aq3LqQI5GpBOVnvRa0o1e4GRfy1Ydp1M/QRJu7gYV2NV6mccYPUAIrrpqpxNFuKs46j+mct+jXuFCvPTVU30l4qxi2cv068rfRj5J1eOm6lnpMx38V493LzzqrvRiJFbd3IWpTzPhcJe0eFZdaRKU93IwdST8EbcrMpRhJGuDSkfvBG32z/TBKzdQHsJYjwAdrNr0E44weqCLlVeS3P5HryNeS3neo3+NAKc16Wp+l+O0saHn1h5y9RjPpaj6SMdpY0HPrP0832Bexn8LeL9LRoh5dNTyhdtYnhLfSyUoo2nVG/LOmsTwlXRggm03n8JNi2tLZrTWXk8b/9k=",
  "base64",
);

function* chunks(data: Uint8Array, start: number, end: number) {
  for (let p = start; p <= end; p += 65536)
    yield data.subarray(p, Math.min(p + 65536, end + 1));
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
    if (grant.privatePair) {
      if (
        !this.house.pairs ||
        this.relay ||
        (name !== "film.mp4" && name !== "0.jpg")
      )
        throw Error();
      const source =
        name === "film.mp4" ? this.house.pairs.bytes(grant) : neutralCover;
      return this.serve(req, res, screen.id, id, name, source);
    }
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
    return this.serve(req, res, screen.id, id, name, file);
  }

  private serve(
    req: IncomingMessage,
    res: ServerResponse,
    screen: string,
    id: string,
    name: string,
    file: string | Uint8Array,
  ) {
    const size = typeof file === "string" ? statSync(file).size : file.length;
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
    const stream =
      typeof file === "string"
        ? createReadStream(file, bytes)
        : Readable.from(chunks(file, start, end), { objectMode: false });
    this.active.set(res, { screen, film: id });
    res.once("close", () => {
      this.active.delete(res);
      stream.destroy();
    });
    stream.on("error", () => res.destroy()).pipe(res);
  }
}
