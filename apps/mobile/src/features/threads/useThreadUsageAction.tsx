import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ServerProvider } from "@t3tools/contracts";
import { exhaustedUsageWindow, remainingPercent } from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react-native";

import type { AppBarAction } from "../../components/ui/AppBar.types";
import { useNowMinuteMs } from "../../lib/clock";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { ThreadUsageRing } from "./ThreadUsageRing";
import type { ThreadUsagePanel } from "./useThreadUsagePanel";

/** The header ring that opens the usage card, once the provider has reported the context window. */
export function useThreadUsageAction(input: {
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly thread: Pick<EnvironmentThreadShell, "modelSelection"> | null;
  readonly providers: ReadonlyArray<ServerProvider> | undefined;
  readonly panel: ThreadUsagePanel;
  readonly disabled: boolean;
}): AppBarAction | null {
  const gt = useGT();
  const now = useNowMinuteMs();
  const { contextWindow, thread, panel, disabled } = input;
  if (contextWindow === null || thread === null) return null;
  const { instanceId, model } = thread.modelSelection;
  const provider = input.providers?.find((entry) => entry.instanceId === instanceId);
  const low =
    exhaustedUsageWindow(provider, now, model, 90) ??
    exhaustedUsageWindow(provider, now, model, 80);
  const usedPercent =
    contextWindow.usedPercentage === null ? null : Math.round(contextWindow.usedPercentage);
  const limitLeft = low ? remainingPercent(low) : null;
  const label =
    usedPercent === null
      ? gt`Context: ${{ usedTokens: formatTokens(contextWindow.usedTokens) }} tokens used`
      : gt`Context: ${{ used: usedPercent }}% used`;
  return {
    id: "thread-usage",
    accessibilityLabel: low
      ? `${label}, ${gt`${{ label: low.label }}: ${{ left: limitLeft }}% left`}`
      : label,
    icon: "chart.bar.xaxis",
    glyph: <ThreadUsageRing usedPercent={usedPercent} limitLeft={limitLeft} disabled={disabled} />,
    disabled,
    separateBackground: false,
    onPress: () => (panel.openedAt === null ? panel.open(Date.now()) : panel.close()),
  };
}
