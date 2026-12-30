function limit(name: string, fallback: number, max: number) {
  const n = Number(process.env[name]);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback;
}
export const limits = {
  ai: limit("AI_CONCURRENCY", 2, 4),
  media: limit("MEDIA_CONCURRENCY", 2, 4),
  timeout: limit("AI_TIMEOUT_MS", 120000, 600000),
};

export function costUsd(model: string, input: number, output: number) {
  try {
    const rates = JSON.parse(process.env.PRICES_PER_MILLION || "{}")[model];
    if (
      !rates ||
      ![rates.input, rates.output].every((n) => Number.isFinite(n) && n >= 0)
    )
      return null;
    const cost = (input * rates.input + output * rates.output) / 1e6;
    return Number.isFinite(cost) ? cost : null;
  } catch {
    return null;
  }
}
