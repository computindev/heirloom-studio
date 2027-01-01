import { createReadStream } from "node:fs";

export const motionPhotoNotice =
  "Esta foto puede incluir vídeo o sonido. Guarda una foto fija aparte o importa el vídeo en otro proyecto.";

// A camera can put a second file after the visible JPEG. Decoding just
// the cover gives no assurance about that recording. In archival mode
// decline the bundle, even if the embedded movie itself has no audio.
// Inspect bytes of the selected photo only, never resolve XMP references.
export async function checkStill(path: string, signal: AbortSignal) {
  const input = createReadStream(path, { signal });
  let tail = Buffer.alloc(0);
  for await (const chunk of input) {
    const data = Buffer.concat([tail, chunk]);
    // Google Motion Photo and earlier MicroVideo, including XMP preserved
    // after a file was split. Samsung's trailer also has a native marker.
    // Look for a movie header as well in case metadata has been removed.
    if (
      data.includes("MotionPhoto_Data") ||
      data.includes("MicroVideoOffset") ||
      data.includes("video/mp4") ||
      (data.includes("MotionPhoto") &&
        /:MotionPhoto(?:\s{0,20}=\s{0,20}["']|>\s{0,20})(?:1|true)/i.test(
          data.toString("latin1"),
        ))
    )
      throw Error(motionPhotoNotice);
    for (
      let i = data.indexOf("ftyp");
      i >= 0;
      i = data.indexOf("ftyp", i + 4)
    ) {
      if (
        i >= 4 &&
        i + 8 <= data.length &&
        data.readUInt32BE(i - 4) >= 16 &&
        data.readUInt32BE(i - 4) <= 4096 &&
        /^(isom|iso\d|mp4[12]|avc1|qt  |M4V |3gp.|dash)/i.test(
          data.toString("latin1", i + 4, i + 8),
        )
      )
        throw Error(motionPhotoNotice);
    }
    tail = data.subarray(-96);
  }
}
