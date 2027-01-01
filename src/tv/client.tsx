import { Aperture } from "lucide-react";
import "./base.css";

export function Brand() {
  return (
    <div className="brand">
      <Aperture aria-hidden />
      Heirloom <i>TV</i>
    </div>
  );
}
export function subtitles(language?: "es" | "en") {
  if (language === "es") return "Subtítulos en español";
  if (language === "en") return "Subtítulos en inglés";
  return "Subtítulos";
}
export const localDate = (t: number) =>
  new Date(t).toLocaleString("es", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export function clock(seconds: number) {
  const n = Math.max(0, Math.floor(seconds));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
export class RequestError extends Error {
  constructor(readonly status: number) {
    super();
  }
}
export async function post<T>(
  url: string,
  body: unknown,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) throw new RequestError(res.status);
  return res.json();
}
