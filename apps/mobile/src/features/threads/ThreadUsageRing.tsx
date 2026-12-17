import { View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { withUniwind } from "uniwind";

import { cn } from "../../lib/cn";

const ThemedSvg = withUniwind(Svg);

const SIZE = 22;
const STROKE = 3;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** Fills as the context window fills. The dot warns that a usage limit is running low. */
export function ThreadUsageRing(props: {
  /** Null when the provider reports tokens without a window size. */
  readonly usedPercent: number | null;
  readonly limitLeft: number | null;
  readonly disabled: boolean;
}) {
  const used = props.usedPercent ?? 0;
  return (
    <View>
      <ThemedSvg
        width={SIZE}
        height={SIZE}
        fill="none"
        colorClassName={
          props.disabled
            ? "accent-icon-subtle"
            : used >= 90
              ? "accent-danger-foreground"
              : used >= 80
                ? "accent-warning-foreground"
                : "accent-header-foreground"
        }
      >
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke="currentColor"
          strokeOpacity={0.25}
          strokeWidth={STROKE}
        />
        {used > 0 ? (
          <Circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            stroke="currentColor"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[(CIRCUMFERENCE * used) / 100, CIRCUMFERENCE]}
            transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
          />
        ) : null}
      </ThemedSvg>
      {props.limitLeft !== null ? (
        <View
          className={cn(
            "absolute -end-1 -top-1 size-2.5 rounded-full android:border-2 android:border-header android:size-3",
            props.limitLeft <= 10 ? "bg-red-500" : "bg-amber-500",
          )}
        />
      ) : null}
    </View>
  );
}
