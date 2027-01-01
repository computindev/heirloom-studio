// The optional soundtrack never counts as a photograph or video.
// The Google picker and private date records retain their original budgets.
export const mixedAlbumLimit = 230;
export const videoAlbumLimit = 30;
export const localMixedAlbumLimit = 1150;
export const localVideoAlbumLimit = 150;
export const localAlbumLimit = (includesPhotos: boolean) =>
  includesPhotos ? localMixedAlbumLimit : localVideoAlbumLimit;
export const albumLimit = (includesPhotos: boolean) =>
  includesPhotos ? mixedAlbumLimit : videoAlbumLimit;

// A suggestion only. The worker verifies the actual frame count after import.
export function albumLength(photos: number, videos: (number | null)[]) {
  const seconds = videos.reduce<number>((total, duration) => {
    if (duration === null) return total + 1.5;
    if (!Number.isFinite(duration) || duration < 1.5) return total;
    return total + Math.min(4, Math.max(1.5, duration - 0.2));
  }, photos * 3);
  return Math.min(60, Math.max(1.5, Math.floor(seconds * 10) / 10));
}

export async function measureAlbum(files: File[]) {
  const photos = files.filter((f) =>
    /\.(png|webp|jpe?g)$/i.test(f.name),
  ).length;
  const queue = files.filter((f) => /\.(mp4|m4v|webm|mkv|mov)$/i.test(f.name));
  const videos = queue.length;
  const durations: (number | null)[] = [];
  // Inspect local metadata concurrently with the upload. Bound decoder use and
  // total wait, even if the browser does not understand the phone's codec.
  const until = Date.now() + 2200;
  async function measure() {
    while (queue.length && Date.now() < until && durations.length < 40) {
      const file = queue.shift()!;
      const duration = await new Promise<number | null>((resolve) => {
        const v = document.createElement("video");
        const url = URL.createObjectURL(file);
        const timeout = setTimeout(
          () => done(null),
          Math.max(1, until - Date.now()),
        );
        function done(value: number | null) {
          clearTimeout(timeout);
          v.onloadedmetadata = v.onerror = null;
          v.removeAttribute("src");
          v.load();
          URL.revokeObjectURL(url);
          resolve(value);
        }
        v.preload = "metadata";
        v.onloadedmetadata = () =>
          done(Number.isFinite(v.duration) ? v.duration : null);
        v.onerror = () => done(null);
        v.src = url;
      });
      durations.push(duration);
    }
  }
  await Promise.all(Array.from({ length: 3 }, measure));
  return {
    photos,
    videos,
    seconds: albumLength(photos, [...durations, ...queue.map(() => null)]),
  };
}

export const moods = [
  {
    label: "Íntimo",
    style: "intimate",
    music: "walzer-tender",
    transition: "cross",
    description: "Planos largos y encadenados para los gestos pequeños.",
  },
  {
    label: "Festivo",
    style: "lively",
    music: "walzer-play",
    transition: "cut",
    description: "Cortes directos y ritmo ágil para la acción.",
  },
  {
    label: "Evocador",
    style: "classic",
    music: "walzer-memory",
    transition: "dip",
    description: "Orden original y pausas en negro al cambiar de acto.",
  },
] as const;
