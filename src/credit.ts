// Share the film's coordinates with the proxy monitor. Fontconfig and the
// browser can resolve Serif differently. Estimate generously in ems and
// reserve room for padding and TV overscan on both sides.
function advance(letter: string) {
  const c = letter.normalize("NFD")[0];
  if (/[ilj .·,']/u.test(c)) return 0.4;
  if (/[a-z]/u.test(c) && !/[mw]/u.test(c)) return 0.69;
  if (/[A-Z0-9]/u.test(c) && !/[MW]/u.test(c)) return 0.94;
  return 1.18;
}

export function creditLayout(raw: string, width: number, height: number) {
  const text = raw.replace(/\s+/gu, " ").trim();
  if (!text) return;
  const target = width > height ? height * 0.059 : width * 0.048;
  const units = (line: string) =>
    Array.from(line.normalize("NFC")).reduce((n, c) => n + advance(c), 0);
  const fit = (lines: string[]) =>
    Math.floor(
      Math.min(target, (width * 0.82) / Math.max(...lines.map(units))),
    );
  let lines = [text];
  // Prefer whole names. Break a single long word only if keeping it on
  // one line would force very small type. Never split a grapheme cluster.
  if (fit(lines) < target * 0.9) {
    const segments = new Intl.Segmenter("und", { granularity: "grapheme" });
    let best = Infinity;
    for (const { index, segment } of segments.segment(text)) {
      if (!index) continue;
      const pair = [text.slice(0, index).trim(), text.slice(index).trim()];
      // A 20% width allowance favors a nearby space over splitting a name.
      const score = Math.max(...pair.map(units)) * (segment === " " ? 0.8 : 1);
      if (score < best) {
        lines = pair;
        best = score;
      }
    }
  }
  const size = fit(lines);
  return {
    text: lines.join("\n"),
    size,
    padding: Math.round(size * 0.27),
    bottom: Math.round(height * 0.075),
  };
}

export function creditStart(total: number, lastShot: number) {
  return (
    total - Math.min(105, Math.floor(total * 0.42), Math.max(50, lastShot - 5))
  );
}

export const creditFade = 6;
