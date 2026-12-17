import { providerClients } from "@t3tools/client-runtime/provider-clients";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { EnvironmentId, UsageLimitsReport } from "@t3tools/contracts";
import { formatTokens } from "@t3tools/shared/usageFormat";
import { T, useGT, useLocale, Var } from "gt-react-native";
import { Pressable, ScrollView, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { useNowMinuteMs } from "../../lib/clock";
import {
  AccountLimits,
  ResetCredits,
  UsageBar,
  useRefreshLimits,
} from "../usage/UsageLimitsSection";
import { useEffect, useEffectEvent, type ReactNode } from "react";

/** The windows whose reset has passed since they were read, or "" while every reading holds. */
function passedResets(report: UsageLimitsReport | null, now: number): string {
  return (report?.accounts ?? [])
    .flatMap((account) =>
      account.limits.windows
        .filter((window) => window.resetsAt !== undefined && Date.parse(window.resetsAt) <= now)
        .map((window) => `${account.id}:${window.id}:${window.resetsAt}`),
    )
    .join(",");
}

function ContextWindowUsage(props: {
  readonly usage: ContextWindowSnapshot;
  readonly trailing: ReactNode;
}) {
  const gt = useGT();
  const locale = useLocale();
  const { usage } = props;
  const max = usage.maxTokens || null;
  const used = usage.usedPercentage === null ? null : Math.round(usage.usedPercentage);
  const usedTokens = formatTokens(usage.usedTokens, locale);
  const threshold = usage.autoCompactThreshold || null;
  return (
    <View className="gap-1 px-4 py-3">
      <View className="flex-row items-center gap-3">
        <Text className="min-w-0 flex-1 text-base font-t3-medium text-foreground">{gt`Context window`}</Text>
        {props.trailing}
      </View>
      <View className="flex-row items-baseline justify-between gap-3">
        <Text className="shrink text-sm text-foreground">
          {max === null
            ? gt`Context: ${{ usedTokens }} tokens used`
            : gt`${{ used: usedTokens }} of ${{ max: formatTokens(max, locale) }} tokens`}
        </Text>
        {used === null ? null : (
          <Text className="text-sm font-t3-medium tabular-nums text-foreground">
            {gt`${{ used }}% used`}
          </Text>
        )}
      </View>
      {max === null || used === null ? null : (
        <UsageBar
          fill={used}
          tick={threshold !== null && threshold < max ? (threshold / max) * 100 : null}
          tone={used >= 90 ? "danger" : used >= 80 ? "warning" : null}
          color={null}
        />
      )}
      {threshold === null ? null : (
        <Text className="text-xs text-foreground-tertiary">
          {gt`Compacts automatically at about ${{ tokens: formatTokens(threshold, locale) }} tokens.`}
        </Text>
      )}
    </View>
  );
}

/** The thread's context window, then its provider's limits. Either can be missing. */
export function ComposerUsageLimits({
  report,
  contextWindow,
  environmentId,
  maxHeight,
  onClose,
}: {
  readonly report: UsageLimitsReport | null;
  readonly contextWindow: ContextWindowSnapshot | null;
  readonly environmentId: EnvironmentId;
  readonly maxHeight: number;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const accounts = report?.accounts ?? [];
  const passed = passedResets(report, useNowMinuteMs());
  // Opening reads the limits again, at most every few minutes. A reset that has passed makes the
  // reading wrong, so that one asks at once, here and while the card stays open.
  const limits = useRefreshLimits(new Set([environmentId]), report !== null && passed === "");
  const { now } = limits;
  const refresh = useEffectEvent(() => void limits.refresh());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- asks the provider for new limits once a window's reset time passes
  useEffect(() => {
    if (passed !== "") refresh();
  }, [passed]);
  const close = (
    <Pressable
      accessibilityLabel={gt`Close`}
      accessibilityRole="button"
      hitSlop={12}
      onPress={onClose}
      className="-me-1 p-1 active:opacity-60"
    >
      <SymbolView name="xmark" size={14} tintColorClassName="accent-icon-muted" type="monochrome" />
    </Pressable>
  );
  const refreshButton = (
    <Pressable
      accessibilityLabel={gt`Refresh`}
      accessibilityRole="button"
      accessibilityState={{ busy: limits.refreshing }}
      disabled={limits.refreshing}
      hitSlop={12}
      onPress={() => void limits.refresh()}
      className="-me-1 size-[22px] items-center justify-center active:opacity-60"
    >
      {limits.refreshing ? (
        <AppActivityIndicator colorClassName="accent-icon-muted" />
      ) : (
        <SymbolView
          name="arrow.clockwise"
          size={14}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      )}
    </Pressable>
  );
  const limitsTrailing =
    contextWindow === null ? (
      <View className="flex-row items-center gap-5">
        {refreshButton}
        {close}
      </View>
    ) : (
      refreshButton
    );
  return (
    <View className="overflow-hidden rounded-[20px] border-continuous bg-card">
      <ScrollView bounces={false} showsVerticalScrollIndicator={false} style={{ maxHeight }}>
        {contextWindow === null ? null : (
          <ContextWindowUsage usage={contextWindow} trailing={close} />
        )}
        {accounts.map((account, index) => {
          const resetCreditInput =
            account.resetCreditInput ??
            (account.instanceId ? { instanceId: account.instanceId } : undefined);
          const driverLabel = providerClients.get(account.driver)?.label ?? account.driver;
          return (
            <AccountLimits
              key={account.id}
              dense
              first={index === 0 && contextWindow === null}
              driver={account.driver}
              accentColor={account.accentColor}
              label={driverLabel}
              instanceLabel={
                account.instanceId
                  ? account.displayName?.trim() ||
                    (String(account.instanceId) !== String(account.driver)
                      ? account.instanceId
                      : driverLabel)
                  : account.label
              }
              detail={account.plan}
              limits={account.limits}
              now={now}
              trailing={index === 0 ? limitsTrailing : undefined}
              footer={
                resetCreditInput && account.limits.resetCredits ? (
                  <ResetCredits
                    dense
                    environmentId={environmentId}
                    input={resetCreditInput}
                    credits={account.limits.resetCredits}
                    now={now}
                  />
                ) : undefined
              }
            />
          );
        })}
        {accounts.length === 0 && contextWindow === null ? (
          <View className="flex-row items-center gap-3 px-4 pt-3">
            <Text className="min-w-0 flex-1 text-base text-foreground">
              <T>Usage limits</T>
            </Text>
            {limitsTrailing}
          </View>
        ) : null}
        {limits.failedLabels.length > 0 ? (
          <Text className="px-4 pb-3 text-xs text-warning-foreground">
            <T>
              <Var>{limits.failedLabels.join(", ")}</Var> could not refresh limits. Showing the last
              known values.
            </T>
          </Text>
        ) : null}
        {report?.notices.map((notice) => (
          <Text
            key={notice}
            className={
              accounts.length === 0 && contextWindow === null
                ? "px-4 py-3 text-xs text-foreground-muted"
                : "border-t border-border-subtle px-4 py-3 text-xs text-foreground-muted"
            }
          >
            {notice}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}
