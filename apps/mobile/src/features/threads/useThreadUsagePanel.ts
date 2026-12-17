import { useState } from "react";
import type { ProviderInstanceId, RunId, RuntimeRequestId } from "@t3tools/contracts";

export interface ThreadUsagePanel {
  /** When the panel opened, which its countdowns count from; null while closed. */
  readonly openedAt: number | null;
  readonly open: (now: number) => void;
  readonly close: () => void;
  /** Late sends clear only their originating thread's panel. */
  readonly closeFor: (threadKey: string) => void;
}

/** The usage card above the composer, opened from the header ring or `/usage-limits`. */
export function useThreadUsagePanel(input: {
  readonly threadKey: string | null;
  readonly instanceId: ProviderInstanceId | undefined;
  readonly runId?: RunId | undefined;
  readonly pendingRequestId?: RuntimeRequestId | undefined;
}): ThreadUsagePanel {
  const [panel, setPanel] = useState<{
    readonly key: string;
    readonly threadKey: string;
    readonly now: number;
  } | null>(null);
  const threadKey = input.threadKey ?? "";
  // Approval/question identity invalidates quota: answering on any client resumes spending.
  const key = [threadKey, input.instanceId, input.runId, input.pendingRequestId].join(":");
  if (panel !== null && panel.key !== key) setPanel(null);
  return {
    openedAt: panel !== null && panel.key === key ? panel.now : null,
    open: (now) => setPanel({ key, threadKey, now }),
    close: () => setPanel(null),
    closeFor: (target) => setPanel((current) => (current?.threadKey === target ? null : current)),
  };
}
