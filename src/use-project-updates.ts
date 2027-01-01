import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Project } from "./schemas/commands";
import { projectSignal } from "./agent/project-signal";
import { editSignal } from "./server/functions/assistant";

export function useProjectUpdates(p?: Project) {
  const client = useQueryClient();
  const current = p && projectSignal(p);
  const signal = useQuery({
    queryKey: ["editSignal", p?.id, current],
    queryFn: () => editSignal({ data: p!.id }),
    enabled: !!p && p.run.status !== "queued" && p.run.status !== "running",
    refetchInterval: 5000,
    retry: false,
    gcTime: 0,
  });
  useEffect(() => {
    if (current && signal.data && current !== signal.data)
      void client.invalidateQueries({ queryKey: ["library"] });
  }, [current, signal.data, client]);
}
