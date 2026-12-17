import { useAtomValue } from "@effect/atom-react";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import { AsyncResult } from "effect/reactivity";
import { part, plural, useGT } from "gt-react-native";
import {
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { Platform, View, type RefreshControlProps, type TextInputInstance } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { SearchField } from "../../components/ui/SearchField";
import { useUnadjustedBottomInset } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { mobilePreferencesAtom, saveMobilePreferences } from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { FileTreeRow } from "../files/FileTreeRow";
import {
  filterReviewFiles,
  reviewFileTreeRows,
  type ReviewFileTreeRow,
} from "./reviewFileTreeRows";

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
  /** What the changed files are filtered by, in the tree and in the list. */
  readonly filter: string;
  readonly setFilter: (query: string) => void;
}

const NO_DIRECTORIES: ReadonlySet<string> = new Set();

function toggled(paths: ReadonlySet<string>, path: string): ReadonlySet<string> {
  const next = new Set(paths);
  if (!next.delete(path)) next.add(path);
  return next;
}

/** Whether changed files show as a tree, kept on the device, and what is closed or left out of it. */
export function useReviewFileTree(threadKey: string | null): ReviewFileTreeState {
  const preferences = useAtomValue(mobilePreferencesAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);
  const [collapsedDirectories, setCollapsedDirectories] = useState(NO_DIRECTORIES);
  // A filter opens every folder with a match, so folders closed under it are its own.
  const [filter, setFilter] = useState({ threadKey, query: "", collapsed: NO_DIRECTORIES });
  const query = filter.threadKey === threadKey ? filter.query : "";
  const filtering = query.trim().length > 0;
  const enabled = AsyncResult.isSuccess(preferences) && preferences.value.reviewFileTree === true;
  return {
    enabled,
    toggle: () => void savePreferences({ reviewFileTree: !enabled }),
    collapsedDirectories: filtering ? filter.collapsed : collapsedDirectories,
    toggleDirectory: (path) => {
      if (filtering) {
        setFilter((current) => ({ ...current, collapsed: toggled(current.collapsed, path) }));
      } else {
        setCollapsedDirectories((current) => toggled(current, path));
      }
    },
    filter: query,
    setFilter: (next) => setFilter({ threadKey, query: next, collapsed: NO_DIRECTORIES }),
  };
}

/** The filter box, kept above the list of changed files it narrows. */
export function ReviewFileFilter(props: {
  readonly files: ReadonlyArray<ReviewNavigatorFile>;
  readonly tree: ReviewFileTreeState;
  readonly topInset: number;
  /** The list in `children`, which starts over at its top as the filter changes. */
  readonly listRef: RefObject<LegendListRef | null>;
  readonly children: (files: ReadonlyArray<ReviewNavigatorFile>) => ReactNode;
}) {
  const { files, tree } = props;
  const gt = useGT();
  const inputRef = useRef<TextInputInstance>(null);
  const matches = filterReviewFiles(files, tree.filter);
  const placeholder = gt`${plural(
    { count: files.length },
    {
      one: part`Filter ${{ count: files.length }} file`,
      other: part`Filter ${{ count: files.length }} files`,
    },
  )}`;
  return (
    <View className="flex-1" style={{ paddingTop: props.topInset }}>
      <View className="flex-row px-4 pt-3 pb-2">
        <SearchField
          inputRef={inputRef}
          autoFocus={false}
          accessibilityLabel={placeholder}
          clearAccessibilityLabel={gt`Clear filter`}
          placeholder={placeholder}
          value={tree.filter}
          onChangeText={(query) => {
            void props.listRef.current?.scrollToOffset({ offset: 0, animated: false });
            tree.setFilter(query);
          }}
        />
      </View>
      {matches.length === 0 && files.length > 0 ? (
        <EmptyState
          variant="plain"
          title={gt`No files match “${{ query: tree.filter.trim() }}”`}
          detail={gt`The filter checks file names and folder paths.`}
          action={
            <Button label={gt`Clear filter`} tone="contrast" onPress={() => tree.setFilter("")} />
          }
        />
      ) : (
        props.children(matches)
      )}
    </View>
  );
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
  readonly listRef: Ref<LegendListRef>;
  readonly refreshControl?: ReactElement<RefreshControlProps>;
  /** Where the caller keeps the list clear of the screen's bottom edge itself. */
  readonly bottomInset?: number;
}) {
  const { listRef, tree, selectedFileId, viewedFileIds } = props;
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
      ref={listRef}
      renderScrollComponent={NativeScrollView}
      className="flex-1"
      data={rows}
      extraData={[selectedFileId, viewedFileIds, props.onSelectFile, tree.toggleDirectory]}
      keyExtractor={(row) => (row.kind === "file" ? `file:${row.file.id}` : `dir:${row.path}`)}
      getItemType={(row) => row.kind}
      estimatedItemSize={Platform.OS === "android" ? 48 : 46}
      initialScrollIndex={initialScrollIndex}
      recycleItems
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentInset={props.bottomInset === undefined ? undefined : { bottom: props.bottomInset }}
      contentInsetAdjustmentBehavior={props.bottomInset === undefined ? "automatic" : "never"}
      contentContainerStyle={{ paddingTop: 8, paddingBottom: 8 + unadjustedBottomInset }}
      refreshControl={props.refreshControl}
      renderItem={renderRow}
    />
  );
}
