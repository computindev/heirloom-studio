import { useEffect, useEffectEvent } from "react";

const channelName = "heirloom-year-notes";

// Announce just that a local decision changed. Each mounted owner view
// rereads its own authorized data, including when the edit came from this tab.
function announce(event: "changed" | "voice") {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(event);
  channel.close();
}

export const announceNotebookChange = () => announce("changed");
export const announceVoiceChange = () => announce("voice");

// A notebook exclusion can withdraw a voice. Changing Home's selected
// recording, however, must not invalidate a separate private search.
export function useVoiceChanges(refresh: () => unknown, enabled = true) {
  useNotebookChanges(refresh, enabled, true);
}

export function useNotebookChanges(
  refresh: () => unknown,
  enabled = true,
  includeVoice = false,
) {
  const latest = useEffectEvent(refresh);
  useEffect(() => {
    if (!enabled || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = ({ data }) => {
      if (data === "changed" || (includeVoice && data === "voice")) latest();
    };
    return () => channel.close();
  }, [enabled, includeVoice]);
}
