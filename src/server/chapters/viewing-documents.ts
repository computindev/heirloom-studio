import { captionFile } from "../../captions";
import type { OwnerCaptionTrack } from "../../owner-caption-track";
import template from "./viewing-room.html?raw";

export type ViewingChapter = {
  entry: string;
  title: string;
  credit?: string;
  frames: number;
  track?: OwnerCaptionTrack;
  generation?: number;
};

export function viewingDocuments(chapters: ViewingChapter[]) {
  // Text inside a script element can terminate it even with an inert JSON
  // type. Use a function replacement so dollar signs in credits stay literal.
  const html = template.replace("{{chapters}}", () =>
    JSON.stringify(
      chapters.map((c) => ({
        entry: c.entry,
        title: c.title,
        credit: c.credit,
        frames: c.frames,
        track: c.track,
        ...(c.track ? { vtt: captionFile(c.track.cues, "vtt") } : {}),
      })),
    ).replaceAll("<", "\\u003c"),
  );
  const line = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ");
  const guide = [
    "Heirloom · Una historia para ver en familia",
    "Conserva la carpeta completa. Abre Ver.html en el navegador para ver la historia sin conexión.",
    "También puedes abrir cada film.mp4 por separado. Si hay subtítulos, elige captions.vtt en el reproductor.",
    "",
    ...chapters.map(
      (c) =>
        c.entry +
        "/film.mp4 · " +
        line(c.title) +
        (c.credit ? " · " + line(c.credit) : ""),
    ),
    "",
    "Esta es una copia permanente sin cifrar. Guárdala en privado.",
    "En Heirloom TV puedes autorizar cada película por separado en cada pantalla. Copia las carpetas numeradas en «Películas recibidas» sin reemplazar las que ya existan.",
    "Para mantener los créditos y ver los capítulos seguidos en el orden de la historia, abre Ver.html.",
    "Para verificar los archivos en macOS, abre Terminal en esta carpeta y ejecuta shasum -a 256 -c SHA256SUMS.",
    "",
  ];
  return new Map([
    ["Ver.html", html],
    ["LEEME.txt", guide.join("\n")],
  ]);
}
