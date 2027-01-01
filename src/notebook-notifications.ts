import { useEffect, useEffectEvent } from "react";

const channelName = "heirloom-year-notes";

// Announce just that a local decision changed. Each mounted owner view
// rereads its own authorized data, including when the edit came from this tab.
export function announceNotebookChange() {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage("changed");
  channel.close();
}

export function useNotebookChanges(refresh: () => unknown, enabled = true) {
  const latest = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = () => {
      latest();
    };
    return () => channel.close();
  }, [enabled]);
}
