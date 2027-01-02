import { createServerFn } from "@tanstack/react-start";

export type LastVerified = {
  scope?: "history" | "edition";
  runId: string;
  liveRevision: number;
  outputRevision: number;
  outputId: string;
  sha256: string;
};
export type BackupChoice =
  | { projectId: string; lastVerified: LastVerified }
  | {
      projectId: string;
      revision: number;
      outputId: string;
      originals: boolean;
      transcripts: boolean;
      notesRevision?: number;
      familyRevision?: number;
      accountsRevision?: number;
    };
export type StoryCopy = { projectId: string; expectedVersion: number };
export const backupStory = createServerFn({ method: "POST" })
  .validator((v: StoryCopy) => {
    if (
      typeof v?.projectId !== "string" ||
      !Number.isSafeInteger(v.expectedVersion) ||
      v.expectedVersion < 1
    )
      throw Error("Revisa la historia.");
    return { projectId: v.projectId, expectedVersion: v.expectedVersion };
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { saveStoryBackup } = await import("./backup.server");
    return saveStoryBackup(data);
  });

export const backupFilm = createServerFn({ method: "POST" })
  .validator((v: BackupChoice): BackupChoice => {
    if (v && typeof v === "object" && "lastVerified" in v) {
      const pin = v.lastVerified;
      if (
        typeof v.projectId !== "string" ||
        typeof pin?.runId !== "string" ||
        (pin.scope !== undefined &&
          pin.scope !== "history" &&
          pin.scope !== "edition") ||
        !pin.runId.length ||
        pin.runId.length > 100 ||
        !Number.isSafeInteger(pin.liveRevision) ||
        !Number.isSafeInteger(pin.outputRevision) ||
        pin.outputRevision < 1 ||
        pin.outputRevision > pin.liveRevision ||
        typeof pin.outputId !== "string" ||
        !/^[a-f0-9]{64}\.mp4$/.test(pin.outputId) ||
        typeof pin.sha256 !== "string" ||
        !/^[a-f0-9]{64}$/.test(pin.sha256)
      )
        throw Error("Revisa la última película verificada.");
      const { scope, runId, liveRevision, outputRevision, outputId, sha256 } =
        pin;
      return {
        projectId: v.projectId,
        lastVerified: {
          scope,
          runId,
          liveRevision,
          outputRevision,
          outputId,
          sha256,
        },
      };
    }
    if (
      typeof v?.projectId !== "string" ||
      typeof v.outputId !== "string" ||
      !/^[a-f0-9]{64}\.mp4$/.test(v.outputId) ||
      !Number.isSafeInteger(v.revision) ||
      v.revision < 1 ||
      typeof v.originals !== "boolean" ||
      typeof v.transcripts !== "boolean" ||
      (v.accountsRevision !== undefined &&
        (!Number.isSafeInteger(v.accountsRevision) ||
          v.accountsRevision < 1)) ||
      (v.familyRevision !== undefined &&
        (!Number.isSafeInteger(v.familyRevision) || v.familyRevision < 1)) ||
      (v.notesRevision !== undefined &&
        (!Number.isSafeInteger(v.notesRevision) || v.notesRevision < 1))
    )
      throw Error("Revisa la versión que quieres guardar.");
    return {
      projectId: v.projectId,
      revision: v.revision,
      outputId: v.outputId,
      originals: v.originals,
      transcripts: v.transcripts,
      notesRevision: v.notesRevision,
      familyRevision: v.familyRevision,
      accountsRevision: v.accountsRevision,
    };
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { saveBackup } = await import("./backup.server");
    return saveBackup(data);
  });

export const inspectBackupNotes = createServerFn({ method: "POST" })
  .validator((id: string) => {
    if (typeof id !== "string" || id.length > 100)
      throw Error("Elige una película.");
    return id;
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { availableNotes } = await import("./backup.server");
    return availableNotes(data);
  });

export const checkBackup = createServerFn({ method: "POST" })
  .validator((id: string) => {
    if (typeof id !== "string" || id.length > 100)
      throw Error("Elige una película.");
    return id;
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { backupProgress } = await import("./backup.server");
    return backupProgress(data);
  });

export const listBackups = createServerFn({ method: "POST" }).handler(
  async () => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { backups } = await import("./backup.server");
    return backups();
  },
);

export const inspectBackup = createServerFn({ method: "POST" })
  .validator((v: string) => {
    if (typeof v !== "string") throw Error("Elige una carpeta.");
    return v;
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { backupSummary } = await import("./backup.server");
    return backupSummary(data);
  });

export const openBackup = createServerFn({ method: "POST" })
  .validator((v: { folder: string; digest: string }) => {
    if (
      typeof v?.folder !== "string" ||
      typeof v.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(v.digest)
    )
      throw Error("Vuelve a elegir la copia.");
    return { folder: v.folder, digest: v.digest };
  })
  .handler(async ({ data }) => {
    const { getRequest, setResponseHeader } =
      await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    setResponseHeader("Cache-Control", "private, no-store");
    const { recoverBackup } = await import("./backup.server");
    return recoverBackup(data.folder, data.digest);
  });
