// FFmpeg writes a temporary 6 kHz mono stream while encoding the proxy.
// One hex digit per 100 ms (three frames). Level is not a speech classifier.
export function envelope(pcm: Buffer) {
  const stride = 600;
  let levels = "";
  for (let i = 0; i + 1 < pcm.length; i += stride * 2) {
    const end = Math.min(i + 2 * stride, pcm.length);
    let energy = 0;
    for (let n = i; n + 1 < end; n += 2)
      energy += (pcm.readInt16LE(n) / 32768) ** 2;
    const db = 10 * Math.log10(energy / stride);
    levels += Math.min(15, Math.max(0, Math.round((db + 54) / 3.6))).toString(
      16,
    );
  }
  return levels;
}
