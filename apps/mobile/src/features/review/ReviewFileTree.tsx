import { useAtomValue } from "@effect/atom-react";
import { LegendList } from "@legendapp/list/react-native";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react-native";
import { useState, type ReactElement } from "react";
import { Platform, View, type RefreshControlProps } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { useUnadjustedBottomInset } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { FileTreeRow } from "../files/FileTreeRow";
import { reviewFileTreeRows, type ReviewFileTreeRow } from "./reviewFileTreeRows";

export interface ReviewNavigatorFile {
  readonly id: string;
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface ReviewFileTreeState {
  readonly enabled: boolean;
  readonly toggle: () => void;
  readonly collapsedDirectories: ReadonlySet<string>;
  readonly toggleDirectory: (path: string) => void;
}

/** Whether changed files show as a tree, kept on the device, and the folders closed in it. */
export function useReviewFileTree(): ReviewFileTreeState {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const [collapsedDirectories, setCollapsedDirectories] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const enabled = AsyncResult.isSuccess(preferences) && preferences.value.reviewFileTree === true;
  return {
    enabled,
    toggle: () => void savePreferences({ reviewFileTree: !enabled }),
    collapsedDirectories,
    toggleDirectory: (path) =>
      setCollapsedDirectories((current) => {
        const next = new Set(current);
        if (!next.delete(path)) next.add(path);
        return next;
      }),
  };
}

export function ReviewFileStats(props: {
  readonly file: ReviewNavigatorFile;
  readonly viewed: boolean;
}) {
  const { additions, deletions } = props.file;
  if (additions === 0 && deletions === 0 && !props.viewed) return null;
  return (
    <View className="flex-row items-center gap-2">
      {additions > 0 ? (
        <Text className="text-2xs font-t3-bold text-adaptive-emerald-700-300">
          +{formatDiffCount(additions)}
        </Text>
      ) : null}
      {deletions > 0 ? (
        <Text className="text-2xs font-t3-bold text-adaptive-rose-700-300">
          −{formatDiffCount(deletions)}
        </Text>
      ) : null}
      {props.viewed ? (
        <SymbolView
          name="checkmark.circle.fill"
          size={16}
          tintColorClassName="accent-adaptive-emerald-600-400"
        />
      ) : null}
    </View>
  );
}

export function ReviewFileTree(props: {
  readonly files: ReadonlyArray<ReviewNavigatorFile>;
  readonly viewedFileIds: ReadonlySet<string>;
  readonly tree: ReviewFileTreeState;
  readonly selectedFileId: string | null;
  readonly onSelectFile: (fileId: string) => void;
  readonly refreshControl?: ReactElement<RefreshControlProps>;
  /** Where the caller lays the list out under its bar itself. */
  readonly inset?: { readonly top: number; readonly bottom: number };
}) {
  const { tree, selectedFileId, viewedFileIds } = props;
  const gt = useGT();
  const unadjustedBottomInset = useUnadjustedBottomInset();
  const rows = reviewFileTreeRows(props.files, tree.collapsedDirectories);
  // Coming back from a diff starts at the file it was opened from.
  const [initialScrollIndex] = useState(() => {
    const index = rows.findIndex((row) => row.kind === "file" && row.file.id === selectedFileId);
    return index === -1 ? undefined : { index, viewPosition: 0.5 };
  });

  const renderRow = ({ item }: { readonly item: ReviewFileTreeRow<ReviewNavigatorFile> }) => {
    if (item.kind === "file") {
      const viewed = viewedFileIds.has(item.file.id);
      return (
        <FileTreeRow
          path={item.file.path}
          name={item.name}
          kind="file"
          depth={item.depth}
          selected={item.file.id === selectedFileId}
          expanded={false}
          faded={viewed}
          accessibilityLabel={viewed ? gt`${{ path: item.file.path }}, viewed` : undefined}
          trailing={<ReviewFileStats file={item.file} viewed={viewed} />}
          onPress={() => props.onSelectFile(item.file.id)}
        />
      );
    }
    return (
      <FileTreeRow
        path={item.path}
        name={item.name}
        kind="directory"
        depth={item.depth}
        selected={false}
        expanded={item.expanded}
        onPress={() => tree.toggleDirectory(item.path)}
      />
    );
  };

  return (
    <LegendList
      renderScrollComponent={NativeScrollView}
      className="flex-1"
      data={rows}
      extraData={[selectedFileId, viewedFileIds, props.onSelectFile, tree.toggleDirectory]}
      keyExtractor={(row) => (row.kind === "file" ? `file:${row.file.id}` : `dir:${row.path}`)}
      getItemType={(row) => row.kind}
      estimatedItemSize={Platform.OS === "android" ? 48 : 46}
      initialScrollIndex={initialScrollIndex}
      recycleItems
      contentInset={props.inset}
      contentInsetAdjustmentBehavior={props.inset ? "never" : "automatic"}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 8 + unadjustedBottomInset }}
      refreshControl={props.refreshControl}
      renderItem={renderRow}
    />
  );
}
