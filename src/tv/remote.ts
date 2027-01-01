import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { RemoteAction, Session } from "./contract";
import { Progress } from "./progress";
import { post } from "./client";

export const remote = <T = unknown>(
  body: RemoteAction,
  options?: RequestInit,
) => post<T>("/watch/remote", body, options);

export const progress = new Progress((film, position, order, signal) =>
  remote(
    { action: "progress", film, position, order },
    { signal, keepalive: true },
  ),
);

export function useSession(enabled: boolean) {
  const [session, set] = useState<Session | "waiting" | "offline">("waiting");
  const [attempt, refresh] = useState(0);
  const loadNow = useRef<() => Promise<Session | undefined>>(undefined);
  const revalidate = useCallback(async () => loadNow.current?.(), []);
  useEffect(() => {
    if (!enabled) {
      set("waiting");
      return;
    }
    let timer: number;
    let active: AbortController | undefined;
    let guest = false;
    function clear(state: "waiting" | "offline") {
      clearTimeout(timer);
      active?.abort();
      set(state);
    }
    async function load() {
      clearTimeout(timer);
      if (document.hidden) return;
      active?.abort();
      const pending = (active = new AbortController());
      const timeout = setTimeout(() => pending.abort(), 4500);
      try {
        const data = await remote<Session>(
          { action: "session" },
          { signal: pending.signal },
        );
        if (pending !== active || pending.signal.aborted) return;
        guest = data.state === "ready" && data.guest;
        progress.sync(data);
        set(data);
        return data;
      } catch {
        if (pending === active) set("offline");
      } finally {
        clearTimeout(timeout);
        if (pending === active && !document.hidden)
          timer = window.setTimeout(load, 2200);
      }
    }
    function offline() {
      clear("offline");
      active = undefined;
      timer = window.setTimeout(load, 2200);
    }
    function hide() {
      clear("waiting");
      active = undefined;
      if (guest)
        void remote({ action: "forget" }, { keepalive: true }).catch(() => {});
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) void load();
    }
    function visibility() {
      if (document.hidden) {
        clear("waiting");
        active = undefined;
      } else void load();
    }
    window.addEventListener("offline", offline);
    window.addEventListener("online", load);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    loadNow.current = load;
    void load();
    return () => {
      loadNow.current = undefined;
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", load);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
      clearTimeout(timer);
      active?.abort();
      active = undefined;
    };
  }, [attempt, enabled]);
  return {
    session,
    revalidate,
    retry: () => {
      set("waiting");
      refresh((n) => n + 1);
    },
  };
}

export const back = (e: KeyboardEvent) =>
  ["Escape", "Backspace", "GoBack", "BrowserBack"].includes(e.key) ||
  [461, 10009].includes(e.keyCode);
export const ok = (e: KeyboardEvent) =>
  ["Enter", "Select", " "].includes(e.key);

// Directional navigation follows rows in DOM order. Preserve native focus,
// Tab navigation, click and screen-reader activation on every control.
export function useRemote(view: string, goBack: () => void, film?: string) {
  const callback = useRef(goBack);
  callback.current = goBack;
  useLayoutEffect(() => {
    const first = document.querySelector<HTMLButtonElement>("[data-start]");
    first?.focus({ preventScroll: true });
    if (view === "shelf") first?.scrollIntoView({ block: "nearest" });
  }, [view, film]);
  useLayoutEffect(() => {
    function press(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (back(e)) {
        e.preventDefault();
        if (!e.repeat) callback.current();
        return;
      }
      if (view === "player") return;
      const rows = Array.from(document.querySelectorAll("[data-row]")).map(
        (row) => Array.from(row.querySelectorAll<HTMLButtonElement>("button")),
      );
      if (!rows.length) return;
      let r = rows.findIndex((row) =>
        row.some((b) => document.activeElement === b),
      );
      if (r < 0) r = 0;
      let c = Math.max(
        0,
        rows[r].findIndex((b) => document.activeElement === b),
      );
      if (ok(e)) {
        e.preventDefault();
        if (!e.repeat) rows[r][c]?.click();
        return;
      }
      switch (e.key) {
        case "ArrowUp":
          r--;
          break;
        case "ArrowDown":
          r++;
          break;
        case "ArrowLeft":
          c--;
          break;
        case "ArrowRight":
          c++;
          break;
        default:
          return;
      }
      e.preventDefault();
      const row = rows[Math.max(0, Math.min(rows.length - 1, r))];
      const target = row[Math.max(0, Math.min(row.length - 1, c))];
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [view]);
}
