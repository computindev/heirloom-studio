import { useEffect } from "react";
import { definePrimitive } from "@ui-sdk/core";
import { createParts } from "@ui-sdk/react/primitive";
import {
  createAgent,
  registerTools,
  type AgentAction,
} from "@ui-sdk/react/agent";

type TargetOptions = {
  value?: string;
  onOpenStudio?: () => void;
  onChooseShot?: (shot: number) => void;
  onPrepareLocal?: (message: string) => Promise<void>;
};
const name = "heirloom-director";
const allowed = ["open", "selectShot", "prepareLocal"] as const;
const target = definePrimitive({
  name,
  options: {
    value: "string",
    onOpenStudio: "callback",
    onChooseShot: "callback",
    onPrepareLocal: "callback",
  },
  state: (options: TargetOptions) => ({ value: options.value ?? "" }),
  sync: (options) => ({ value: options.value ?? "" }),
  controlled: ["value"],
  api: (context) => ({
    open() {
      context.options().onOpenStudio?.();
    },
    selectShot(shot: number) {
      context.options().onChooseShot?.(shot);
    },
    async prepareLocal(message: string) {
      await context.options().onPrepareLocal?.(message);
    },
  }),
  slots: (slot) => ({ root: slot({ attrs: () => ({ role: "group" }) }) }),
  agent: { actions: [...allowed] },
});
export const { Root: DirectorTarget } = createParts(target, { root: "div" });

// Snapshot only the status string on the trigger. Keep the dialog (including
// its composer, consent, playback and review buttons) outside the primitive.
export function allowStudioAction(step: AgentAction) {
  if (step.component !== name || step.confirm) return false;
  const [arg] = step.args;
  switch (step.action) {
    case "open":
      return step.args.length === 0;
    case "selectShot":
      return (
        step.args.length === 1 &&
        typeof arg === "number" &&
        Number.isSafeInteger(arg) &&
        arg > 0
      );
    case "prepareLocal":
      return (
        step.args.length === 1 &&
        typeof arg === "string" &&
        !!arg.trim() &&
        arg.length <= 600
      );
    default:
      return false;
  }
}
export function useDirectorTools() {
  useEffect(() => {
    if (!("modelContext" in document)) return;
    try {
      const agent = createAgent({ allow: allowStudioAction });
      return registerTools(agent, { allow: allowStudioAction });
    } catch {
      // WebMCP is optional. An older browser can always use the local chat.
    }
  }, []);
}
