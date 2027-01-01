import { albumLength, mixedAlbumLimit, videoAlbumLimit } from "../../album";
import { createWriteStream } from "node:fs";
import { mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { hash } from "../editorial/bounds";
import { albumInventory } from "../jobs/album-preview";
import { imports, pickerMarker } from "../jobs/db";

const api = "https://photospicker.googleapis.com/v1/";
export class PickerError extends Error {}

export type Session = {
  id: string;
  pickerUri: string;
  mediaItemsSet?: boolean;
  pollingConfig?: { pollInterval?: string; timeoutIn?: string };
  expireTime?: string;
};
type Item = {
  type: "PHOTO" | "VIDEO";
  createTime: string;
  mediaFile: {
    baseUrl: string;
    mimeType: string;
    mediaFileMetadata?: { videoMetadata?: { processingStatus?: string } };
  };
};

async function authorized(
  url: string,
  token: string,
  signal: AbortSignal,
  init?: RequestInit,
) {
  const response = await fetch(url, {
    ...init,
    signal,
    redirect: "error",
    headers: { Authorization: "Bearer " + token, ...init?.headers },
  });
  if (!response.ok)
    throw new PickerError(
      response.status === 403
        ? "Google denegó el acceso. Habilita Google Photos Picker API en el proyecto del cliente OAuth y revisa el permiso."
        : response.status === 401
          ? "La autorización de Fotos venció. Vuelve a conectar."
          : response.status === 429
            ? "Google Fotos alcanzó el límite de solicitudes. Espera antes de reintentar."
            : "Google Fotos no pudo completar el pedido. Vuelve a intentarlo.",
    );
  return response;
}

export async function openPicker(
  token: string,
  signal: AbortSignal,
): Promise<Session> {
  const r = await authorized(api + "sessions", token, signal, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pickingConfig: { maxItemCount: String(mixedAlbumLimit) },
    }),
  });
  return r.json();
}
export function readPicker(id: string, token: string, signal: AbortSignal) {
  return authorized(
    api + "sessions/" + encodeURIComponent(id),
    token,
    signal,
  ).then((r) => r.json() as Promise<Session>);
}
export async function deletePicker(id: string, token: string) {
  await authorized(
    api + "sessions/" + encodeURIComponent(id),
    token,
    AbortSignal.timeout(5000),
    { method: "DELETE" },
  ).catch(() => {});
}

const mediaTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["video/mp4", "mp4"],
  ["video/quicktime", "mov"],
  ["video/webm", "webm"],
]);

async function copy(
  item: Item,
  prefix: string,
  token: string,
  signal: AbortSignal,
) {
  const file = item.mediaFile,
    video = item.type === "VIDEO";
  if (
    video &&
    file.mediaFileMetadata?.videoMetadata?.processingStatus !== "READY"
  )
    throw new PickerError(
      "Hay un vídeo que Google aún no puede entregar. Espera o elige otro.",
    );
  const url = new URL(file.baseUrl);
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".googleusercontent.com") ||
    url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error();
  // Google may store HEIC. For formats outside the local photo pipeline ask
  // for a large supported rendition and verify the actual response type.
  const suffix = video
    ? "=dv"
    : mediaTypes.has(file.mimeType)
      ? "=d"
      : "=w8192-h8192";
  const response = await authorized(url.href + suffix, token, signal);
  const type =
    response.headers.get("content-type")?.split(";")[0].toLowerCase() ?? "";
  const ext = mediaTypes.get(type);
  if (!response.body || !ext || !type.startsWith(video ? "video/" : "image/")) {
    await response.body?.cancel();
    throw new PickerError(
      "Formato incompatible. Elige fotos JPEG, PNG o WebP y vídeos MP4, MOV o WebM.",
    );
  }
  let bytes = 0;
  await pipeline(
    response.body as unknown as AsyncIterable<Uint8Array>,
    async function* (source) {
      for await (const part of source) {
        bytes += part.byteLength;
        if (bytes >= 8 * 1024 ** 3)
          throw new PickerError("Cada archivo debe pesar menos de 8 GB.");
        yield part;
      }
      if (!bytes) throw Error();
    },
    createWriteStream(prefix + "." + ext, { flags: "wx", mode: 0o600 }),
    { signal },
  );
}

export async function importSelection(
  id: string,
  token: string,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const items: Item[] = [];
  let page = "",
    pages = 0;
  do {
    const params = new URLSearchParams({ sessionId: id, pageSize: "100" });
    if (page) params.set("pageToken", page);
    const r = await authorized(api + "mediaItems?" + params, token, signal);
    const data = (await r.json()) as {
      mediaItems?: Item[];
      nextPageToken?: string;
    };
    items.push(...(data.mediaItems ?? []));
    if (items.length > mixedAlbumLimit || ++pages > mixedAlbumLimit)
      throw new PickerError(
        `Elige hasta ${mixedAlbumLimit} archivos en total.`,
      );
    page = data.nextPageToken ?? "";
  } while (page);
  const photos = items.some((i) => i.type === "PHOTO");
  if (!items.length)
    throw new PickerError("No elegiste archivos en Google Fotos.");
  if (!photos && items.length > videoAlbumLimit)
    throw new PickerError(
      `Si solo eliges vídeos, el máximo es ${videoAlbumLimit}.`,
    );
  items.sort((a, b) => Date.parse(a.createTime) - Date.parse(b.createTime));
  const tmp = await mkdtemp(join(imports, ".ingest-"));
  const label = "Google Fotos " + crypto.randomUUID().slice(0, 12);
  try {
    for (const [index, item] of items.entries()) {
      signal.throwIfAborted();
      progress("Copiando " + (index + 1) + " de " + items.length + "…");
      await copy(
        item,
        join(tmp, String(index + 1).padStart(3, "0")),
        token,
        signal,
      );
    }
    await writeFile(join(tmp, pickerMarker), "", { flag: "wx", mode: 0o600 });
    signal.throwIfAborted();
    const albumVersion = albumInventory(tmp, hash(label), true).version;
    await rename(tmp, join(imports, label));
    const stills = items.filter((i) => i.type === "PHOTO").length;
    const videos = items.length - stills;
    return {
      folderId: hash(label),
      albumVersion,
      photos,
      count: items.length,
      album: {
        photos: stills,
        videos,
        seconds: albumLength(stills, Array(videos).fill(null)),
      },
    };
  } finally {
    await rm(tmp, { force: true, recursive: true });
  }
}
