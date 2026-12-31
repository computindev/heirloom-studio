import type { Film, Session } from "./contract";

type Entry = {
  position: number;
  order: number;
  saved: number;
  attempts: number;
  next: number;
  timer?: ReturnType<typeof setTimeout>;
  sending?: number;
};

// Keep the newest frame until acknowledged, across player unmounts and
// temporary disconnects. Only a final flush can bypass a slow in-flight write.
export class Progress {
  private entries = new Map<string, Entry>();

  constructor(
    private send: (
      film: string,
      position: number,
      order: number,
      signal: AbortSignal,
    ) => Promise<unknown>,
  ) {}

  sync(session: Session) {
    const retained = new Map<string, Entry>();
    if (session.state === "ready")
      for (const film of session.films) {
        const order = film.order ?? 0;
        const entry = this.entries.get(film.id);
        if (entry && entry.order > order) {
          if (entry.attempts >= 5 && !entry.sending) {
            entry.attempts = 0;
            this.schedule(film.id, entry);
          }
          retained.set(film.id, entry);
        } else {
          retained.set(film.id, {
            position: film.position,
            order,
            saved: order,
            attempts: 0,
            next: 0,
          });
        }
      }
    for (const [id, entry] of this.entries) {
      if (retained.get(id) !== entry) clearTimeout(entry.timer);
    }
    this.entries = retained;
  }

  position(film: Film) {
    return this.entries.get(film.id)?.position ?? film.position;
  }

  // A fresh grant appears first in the collection. Prefer the most recently
  // watched unfinished film, including a checkpoint still waiting to sync.
  resume(films: Film[]) {
    let latest: Film | undefined;
    let order = -1;
    for (const film of films) {
      const entry = this.entries.get(film.id) ?? film;
      if (
        entry.position > 0 &&
        entry.position < film.frames &&
        (entry.order ?? 0) > order
      ) {
        latest = film;
        order = entry.order ?? 0;
      }
    }
    return latest;
  }

  record(id: string, frame: number, flush: boolean) {
    const entry = this.entries.get(id);
    if (!entry) return;
    if (entry.position !== frame) {
      entry.position = frame;
      entry.order = Math.max(Date.now(), entry.order + 1);
    }
    if (entry.saved === entry.order || entry.sending === entry.order) return;
    if (flush) void this.write(id, entry);
    else this.schedule(id, entry);
  }

  private schedule(id: string, entry: Entry) {
    if (entry.timer || entry.sending || entry.attempts >= 5) return;
    entry.timer = setTimeout(
      () => void this.write(id, entry),
      Math.max(0, entry.next - Date.now()),
    );
  }

  private async write(id: string, entry: Entry) {
    clearTimeout(entry.timer);
    entry.timer = undefined;
    const { position, order } = entry;
    entry.sending = order;
    entry.next = Date.now() + 500;
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 3000);
    try {
      await this.send(id, position, order, request.signal);
      if (entry.sending !== order) return;
      entry.saved = order;
      entry.attempts = 0;
    } catch {
      if (entry.sending !== order) return;
      entry.next = Date.now() + 500 * 2 ** Math.min(4, entry.attempts++);
    } finally {
      clearTimeout(timeout);
    }
    entry.sending = undefined;
    if (this.entries.get(id) === entry && entry.saved !== entry.order)
      this.schedule(id, entry);
  }
}
