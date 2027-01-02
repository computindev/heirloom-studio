// Owner recovery only. A story adds order and attribution to ordinary
// private project backups. It is never a grant or a package for sharing.
import { lstat, mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Schema as S } from "effect";
import type { ArchiveProgress, ChapterStage } from "../../backup-progress";
import { Chapter } from "../../chapters";
import { exportProject } from "../archive/export";
import { reclaimRecoveries } from "../archive/recovery-journal";
import {
  newDirectory,
  outside,
  readIndex,
  recheckDirectory,
  seal,
  sha256,
} from "../archive/files";
import { ArchiveError, filmPath } from "../archive/format";
import {
  nestedProject,
  recoveryLibrary,
  type PreparedRecovery,
} from "../archive/restore";
import { published } from "./films";
import {
  ChapterError,
  ensure,
  library,
  ordered,
  read,
  save,
  strict,
} from "./store";

const Story = S.Struct({
  format: S.Literal("heirloom-story"),
  version: S.Literal(1),
  chapters: S.Array(Chapter).check(S.isMinLength(2)),
});
type Chapters = typeof Story.Type.chapters;
type Progress = (stage: ChapterStage, position: number, total: number) => void;
const project = (c: Chapter) => "projects/" + c.projectId;
const index = (c: Chapter) => project(c) + "/SHA256SUMS";
const movie = (c: Chapter) =>
  project(c) + "/" + filmPath({ revision: c.revision, id: c.movieId });
const playlist = (chapters: Chapters) => chapters.map(movie).join("\n") + "\n";

export const warning =
  "Copia privada sin cifrar. Incluye todas las exportaciones guardadas, las tomas sin usar, la música y las voces de cada proyecto. Conserva los originales por separado.";

function documents(chapters: Chapters) {
  // Keep control characters out of the guide. Only generated relative paths
  // enter the playlist. The manifest retains the exact approved wording.
  const label = (s: string) => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ");
  const guide = [
    "Heirloom · Historia aprobada",
    warning,
    "Abre HISTORIA.m3u con un reproductor de listas o reproduce estos MP4 en orden.",
    "",
    ...chapters.flatMap((c, i) => [
      i +
        1 +
        ". " +
        label(c.title) +
        (c.credit ? " · Aporte de " + label(c.credit) : ""),
      movie(c),
      "",
    ]),
    "story.json conserva el orden, los títulos, las atribuciones y las huellas de las películas aprobadas.",
    "Cada carpeta de projects contiene un proyecto editable. Su última exportación puede ser distinta de la película elegida.",
    "Esta copia omite originales, notas privadas, transcripciones, subtítulos, propuestas y permisos de acceso.",
    "Guarda la carpeta completa en otro disco privado. No la envíes para compartir una película.",
    "",
    "Para recuperar la historia en tu biblioteca actual, coloca la carpeta completa en la ubicación de copias de Heirloom.",
    "Mis proyectos → Recuperar una copia → Copia guardada → Recuperar como historia nueva → Ver historia recuperada.",
    "Se crean proyectos independientes para cada capítulo. Cada película conserva su edición aprobada y su crédito.",
    "",
    "Para revisar la copia y recuperar la historia completa en otra biblioteca, usa Heirloom instalado y sustituye las rutas.",
    'pnpm chapters verify "/ruta/copia"',
    'pnpm chapters restore "/ruta/copia" "/ruta/recuperacion-nueva"',
    "Guarda el identificador nuevo de Proyecto de apertura que muestra la recuperación.",
    "Antes de iniciar la biblioteca recuperada, espera a que terminen los trabajos y cierra Heirloom Studio. Si usas pnpm dev, pulsa Ctrl+C en su terminal para liberar el puerto 3000.",
    "En la misma terminal donde seguirás trabajando, selecciona la biblioteca recuperada.",
    'export WORKSPACE_ROOT="/ruta/recuperacion-nueva/workspace"',
    'export IMPORT_ROOT="/ruta/recuperacion-nueva/imports"',
    "pnpm dev",
    "En el proyecto de apertura elige Vista previa → Abrir capítulos → Ver historia aprobada.",
    "Para guardar otra copia, termina los trabajos y pulsa Ctrl+C. En esa misma terminal, sustituye ID_NUEVO por el identificador de apertura recuperado. Si cambias de terminal, repite primero las dos órdenes export.",
    'pnpm chapters export ID_NUEVO "/ruta/copia-nueva"',
    'pnpm chapters verify "/ruta/copia-nueva"',
    "Sin Heirloom, ejecuta sha256sum -c SHA256SUMS (Linux) o shasum -a 256 -c SHA256SUMS (macOS) aquí y dentro de cada proyecto.",
    "Si falla una comprobación, conserva las copias y busca otro respaldo verificado.",
    "",
  ].join("\n");
  return new Map([
    [
      "story.json",
      JSON.stringify(
        { format: "heirloom-story", version: 1, chapters },
        null,
        2,
      ) + "\n",
    ],
    ["HISTORIA.m3u", playlist(chapters)],
    ["RECUPERAR.txt", guide],
  ]);
}

// A new library has fresh project IDs and no prior commands. Count just
// the preview and approval for each addition, omitting rejected drafts.
function approvedStory(chapters: Chapters) {
  const story = {
    projectId: chapters[0].projectId,
    version: 2 * (chapters.length - 1),
    chapters,
  };
  ordered(story);
  return story;
}

async function openStory(path: string, expectedDigest?: string) {
  const dir = await realpath(path);
  const { sums, digest, recheck, document } = await readIndex(
    dir,
    "story",
    expectedDigest,
  );
  const json = await document("story.json");
  let chapters: Chapters;
  try {
    chapters = S.decodeUnknownSync(Story, strict)(JSON.parse(json)).chapters;
  } catch {
    throw new ChapterError("El índice de la historia no es válido.");
  }
  approvedStory(chapters);
  ensure(
    sums.size === chapters.length + 3 &&
      chapters.every((c) => sums.has(index(c))),
    "El índice de huellas no corresponde a los capítulos.",
  );
  await document("RECUPERAR.txt");
  ensure(
    (await document("HISTORIA.m3u")) === playlist(chapters),
    "La lista de reproducción no corresponde a los capítulos.",
  );
  return { dir, chapters, sums, digest, recheck };
}

// Read one project at a time. The revision alone cannot identify an
// edition, including a film-only publication of a historical edit.
async function* projects(
  { dir, chapters, sums }: Awaited<ReturnType<typeof openStory>>,
  stage: ChapterStage,
  progress?: Progress,
) {
  for (const [i, chapter] of chapters.entries()) {
    progress?.(stage, i + 1, chapters.length);
    const copy = await nestedProject(
      join(dir, project(chapter)),
      sums.get(index(chapter))!,
    );
    const m = copy.manifest;
    ensure(
      m.id === chapter.projectId &&
        !m.notes &&
        !m.contributions &&
        !m.photoAccounts &&
        !m.includeTranscripts &&
        m.originals === null,
      "Se esperaba una copia de montaje del proyecto sin datos privados adicionales.",
    );
    const films = [...m.revisions.map((r) => r.output), ...m.playbackHistory];
    ensure(
      films.some(
        (o) =>
          o.id === chapter.movieId &&
          o.revision === chapter.revision &&
          o.receipt.final.sha256 === chapter.sha256,
      ),
      "La película no corresponde al capítulo aprobado.",
    );
    yield { chapter, copy };
  }
}

// Filesystem, schema and database exceptions can contain private paths or
// rejected metadata. Only explicitly authored archive diagnostics reach callers.
async function ownerRecovery<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (e) {
    if (e instanceof ChapterError || e instanceof ArchiveError) throw e;
    if ((e as NodeJS.ErrnoException)?.code === "ENOSPC")
      throw new ChapterError(
        "No hay espacio suficiente para recuperar la historia.",
      );
    throw new ChapterError(
      "No se pudo comprobar la historia completa. Revisa la copia y el disco.",
    );
  }
}

async function selectedStory(path: string, expectedDigest?: string) {
  ensure(
    (await lstat(path)).isDirectory(),
    "Elige una carpeta de historia sin enlaces simbólicos.",
  );
  return openStory(path, expectedDigest);
}

export function inspectStory(path: string) {
  return ownerRecovery(async () => {
    const story = await selectedStory(path);
    const checks = [story.recheck];
    for (const chapter of story.chapters) {
      const nested = await readIndex(
        join(story.dir, project(chapter)),
        "project",
        story.sums.get(index(chapter))!,
      );
      checks.push(nested.recheck);
    }
    for (const check of checks) check();
    return {
      digest: story.digest,
      count: story.chapters.length,
      chapters: story.chapters.map(({ title, credit }) =>
        credit === undefined ? { title } : { title, credit },
      ),
    };
  });
}

export function verifyStory(
  path: string,
  progress?: Progress,
  expectedDigest?: string,
  itemProgress?: ArchiveProgress,
) {
  return ownerRecovery(async () => {
    const story = await openStory(path, expectedDigest);
    const checks = [];
    for await (const { copy } of projects(story, "Verificando", progress))
      checks.push(await copy.verifyPayload(itemProgress));
    // An earlier chapter can change while a later chapter is being read.
    for (const check of checks) await check();
    story.recheck();
    await recheckDirectory(path, story.dir);
    return story.chapters.length;
  });
}

export async function exportStory(
  projectId: string,
  destination: string,
  roots: { work: string; inputs: string },
  progress?: Progress,
  {
    expectedVersion,
    itemProgress,
  }: { expectedVersion?: number; itemProgress?: ArchiveProgress } = {},
) {
  const work = await realpath(roots.work);
  const approved = () =>
    library(work, false, (db) => {
      db.exec("BEGIN");
      const { chapters, version } = read(db, projectId).story;
      ensure(
        expectedVersion === undefined || version === expectedVersion,
        "La historia cambió. Vuelve a revisarla antes de guardar la copia.",
      );
      ensure(chapters.length >= 2, "Elige una historia aprobada.");
      return {
        chapters,
        outputs: chapters.map((chapter) => published(db, chapter)),
      };
    });
  const { chapters, outputs } = approved();
  const target = await outside(destination, work, roots.inputs);
  return newDirectory(target, async (dir) => {
    await mkdir(join(dir, "projects"), { mode: 0o700 });
    const sums = new Map<string, string>();
    for (const [i, c] of chapters.entries()) {
      progress?.("Copiando", i + 1, chapters.length);
      await exportProject(c.projectId, join(dir, project(c)), {
        work,
        inputs: roots.inputs,
        originals: false,
        transcripts: false,
        chapterOutput: outputs[i],
        progress: itemProgress,
      });
      sums.set(index(c), await sha256(join(dir, index(c))));
    }
    await seal(dir, documents(chapters), sums);
    const count = await verifyStory(dir, progress, undefined, itemProgress);
    ensure(isDeepStrictEqual(chapters, approved().chapters));
    return count;
  });
}

export async function restoreStory(
  path: string,
  destination: string,
  progress?: Progress,
) {
  const story = await openStory(path);
  return newDirectory(await outside(destination, story.dir), async (dir) => {
    const db = await recoveryLibrary(
      join(dir, "workspace"),
      join(dir, "imports"),
    );
    const result = await installStory(db, story, progress);
    db.flushNewWorkspace();
    return result;
  });
}

export function duplicateStory(
  path: string,
  expectedDigest: string,
  progress?: Progress,
) {
  return ownerRecovery(async () => {
    ensure(
      /^[a-f0-9]{64}$/.test(expectedDigest),
      "Vuelve a elegir la copia de la historia.",
    );
    const story = await selectedStory(path, expectedDigest);
    const db = await import("../jobs/db");
    reclaimRecoveries(db);
    return installStory(db, story, progress);
  });
}

async function installStory(
  db: typeof import("../jobs/db"),
  story: Awaited<ReturnType<typeof openStory>>,
  progress?: Progress,
) {
  const prepared: PreparedRecovery[] = [];
  const checks = [story.recheck];
  const chapters: Chapter[] = [];
  try {
    for await (const { chapter, copy } of projects(
      story,
      "Recuperando",
      progress,
    )) {
      const staged = await copy.stage(db);
      prepared.push(staged);
      checks.push(copy.recheck, staged.recheck);
      chapters.push({ ...chapter, projectId: staged.id });
    }
    const restored = approvedStory(chapters);
    library(db.root, true, (sql) => {
      for (const check of checks) check();
      for (const project of prepared) db.insertRecovery(sql, project.versions);
      for (const c of chapters) published(sql, c);
      ensure(
        !sql
          .prepare("SELECT 1 FROM chapter_stories WHERE project=?")
          .get(restored.projectId),
      );
      save(sql, restored);
      for (const project of prepared) project.protect(sql);
    });
    for (const project of prepared) project.complete();
    return { projectId: restored.projectId, count: chapters.length };
  } catch (e) {
    for (const project of prepared.reverse()) await project.discard();
    throw e;
  }
}
