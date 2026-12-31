import { createServerFn } from "@tanstack/react-start";

export const versionHistory = createServerFn({ method: "GET" })
  .validator((input: { projectId: string; expectedRevision: number }) => {
    if (
      typeof input?.projectId !== "string" ||
      !input.projectId ||
      input.projectId.length > 100 ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 1
    )
      throw Error("Proyecto o revisión no válidos.");
    return {
      projectId: input.projectId,
      expectedRevision: input.expectedRevision,
    };
  })
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { local } = await import("./local.server");
    local(getRequest());
    const { editVersions } = await import("../jobs/db");
    return editVersions(data.projectId, data.expectedRevision);
  });
