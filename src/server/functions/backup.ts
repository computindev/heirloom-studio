import { createServerFn } from "@tanstack/react-start";

export type BackupChoice = {
  projectId: string;
  revision: number;
  outputId: string;
  originals: boolean;
  transcripts: boolean;
};
export const backupFilm = createServerFn({ method: "POST" })
  .validator((v: BackupChoice) => {
    if (
      typeof v?.projectId !== "string" ||
      typeof v.outputId !== "string" ||
      !/^[a-f0-9]{64}\.mp4$/.test(v.outputId) ||
      !Number.isSafeInteger(v.revision) ||
      v.revision < 1 ||
      typeof v.originals !== "boolean" ||
      typeof v.transcripts !== "boolean"
    )
      throw Error("Revisa la versión que quieres guardar.");
    return {
      projectId: v.projectId,
      revision: v.revision,
      outputId: v.outputId,
      originals: v.originals,
      transcripts: v.transcripts,
    };
  })
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    const { saveBackup } = await import("./backup.server");
    return saveBackup(data);
  });
