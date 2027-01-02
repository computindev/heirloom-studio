// Progress contains counters and fixed labels only. The receipt is returned
// to the caller that requested the copy after verification succeeds.
export type ArchiveStep =
  "Copiando archivos" | "Comprobando tomas" | "Verificando la copia";

export type ArchiveProgress = (
  stage: ArchiveStep,
  completed: number,
  total: number,
) => void;

export type ChapterStage = "Copiando" | "Verificando" | "Recuperando";

export type BackupProgress = {
  kind: "project" | "story";
  chapter?: { stage: ChapterStage; position: number; total: number };
  items?: { stage: ArchiveStep; completed: number; total: number };
};
