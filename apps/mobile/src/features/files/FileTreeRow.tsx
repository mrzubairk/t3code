import type { ProjectEntry } from "@t3tools/contracts";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { PierreEntryIcon } from "../../components/PierreEntryIcon";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

export function FileTreeRow(props: {
  readonly path: string;
  readonly name: string;
  readonly kind: ProjectEntry["kind"];
  readonly depth: number;
  readonly selected: boolean;
  readonly expanded: boolean;
  readonly ignored?: boolean;
  readonly faded?: boolean;
  readonly accessibilityLabel?: string | undefined;
  readonly trailing?: ReactNode;
  readonly onPressIn?: () => void;
  readonly onPress: () => void;
}) {
  const isDirectory = props.kind === "directory";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.path}
      accessibilityState={{
        selected: props.selected,
        expanded: isDirectory ? props.expanded : undefined,
      }}
      onPressIn={props.onPressIn}
      onPress={props.onPress}
      className={cn(
        "mx-2 min-h-[46px] flex-row items-center gap-2 rounded-[12px] px-2 active:bg-subtle android:min-h-[48px]",
        props.selected && "bg-thread-selected",
      )}
      style={{ paddingLeft: 8 + props.depth * 18 }}
    >
      {isDirectory ? (
        <SymbolView
          name={props.expanded ? "chevron.down" : "chevron.right"}
          size={12}
          tintColorClassName="accent-icon-muted"
          type="monochrome"
        />
      ) : (
        <View className="w-3" />
      )}
      <View className={cn(props.faded && "opacity-60")}>
        <PierreEntryIcon path={props.path} kind={props.kind} size={17} />
      </View>
      <Text
        className={cn(
          "min-w-0 flex-1 text-sm leading-normal",
          props.faded && !props.selected && "opacity-60",
          props.selected
            ? "font-t3-bold text-thread-selected-foreground"
            : props.ignored
              ? "font-t3-medium text-foreground-tertiary"
              : "font-t3-medium text-foreground-secondary",
        )}
        numberOfLines={1}
        // Folders joined into one row ("apps/api/src") stay recognizable by both ends.
        ellipsizeMode={props.name.includes("/") ? "middle" : "tail"}
      >
        {props.name}
      </Text>
      {props.trailing}
    </Pressable>
  );
}
