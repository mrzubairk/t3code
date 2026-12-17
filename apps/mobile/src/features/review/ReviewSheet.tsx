import { useAtomValue } from "@effect/atom-react";
import { settlePromise, squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { AsyncResult } from "effect/reactivity";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { LegendList, type LegendListRef } from "@legendapp/list/react-native";
import { useNavigation, usePreventRemove, type StaticScreenProps } from "@react-navigation/native";
import { AppBar } from "../../components/ui/AppBar";
import type { AppBarMenuItem } from "../../components/ui/AppBar.types";
import type { ReviewSectionItem } from "./reviewModel";
import { useReviewHeaderPresentation } from "./useReviewHeaderPresentation";
import { T, useGT, Var, plural, part as gtPart } from "gt-react-native";
import {
  type Ref,
  type ReactElement,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, ScrollView, type NativeSyntheticEvent, StyleSheet, View } from "react-native";
import { RefreshControl } from "../../components/ui/RefreshControl";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReduceMotionEnabled } from "../../lib/appState";
import { useContentTopInset, useSheetContentBottomInset } from "../../components/ui/useBarInset";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { SymbolView } from "../../components/ui/AppSymbol";
import {
  ContentBand,
  ContentStatus,
  contentStatusContainerStyle,
} from "../../components/ui/ContentBand";
import { PaneListItem } from "../../components/ui/PaneListItem";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { SheetPane } from "../../components/ui/SheetPane";
import { Toast } from "../../components/ui/Toast";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useThreadDraftForThread } from "../../state/use-thread-composer-state";
import { EnvironmentConnectionNotice } from "../connection/EnvironmentConnectionNotice";
import { useRetryEnvironment } from "../connection/useRetryEnvironment";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import {
  Inspector,
  useAdaptiveWorkspaceLayout,
  useWorkspacePaneState,
} from "../layout/AdaptiveWorkspaceLayout";
import { useSelectedThreadWorktree } from "../../state/use-selected-thread-worktree";
import { reviewViewedFilesAtom, setReviewFileViewed } from "../../state/review-viewed-files";
import { useAtomCommand } from "../../state/use-atom-command";
import { setReviewFileExpanded, useReviewCacheForThread } from "./reviewState";
import {
  isNativeReviewDiffDrawEvent,
  type NativeReviewDiffViewHandle,
  resolveNativeReviewDiffView,
} from "../diffs/nativeReviewDiffSurface";
import { NATIVE_REVIEW_DIFF_CONTENT_WIDTH, nativeReviewRowId } from "./nativeReviewDiffAdapter";
import type { ReviewExpandDirection } from "./reviewDiffExpansion";
import { useAppearanceCodeSurface } from "../settings/appearance/useAppearanceCodeSurface";
import { useReviewDiffData } from "./useReviewDiffData";
import { useReviewDiffPrewarming } from "./useReviewDiffPrewarming";
import { useReviewFileVisibility } from "./reviewFileVisibility";
import { useReviewSections } from "./useReviewSections";
import { useNativeReviewDiffBridge } from "./useNativeReviewDiffBridge";
import {
  type ReviewSelectionActionState,
  useReviewCommentSelectionController,
} from "./useReviewCommentSelectionController";
import { resolveReviewAvailability } from "./reviewAvailability";
import { resolveSelectedReviewFileId } from "./reviewPaneSelection";
import {
  ReviewFileFilter,
  ReviewFileStats,
  ReviewFileTree,
  useReviewFileTree,
  type ReviewFileTreeState,
  type ReviewNavigatorFile,
} from "./ReviewFileTree";
import { filterReviewFiles, reviewFilesInTreeOrder } from "./reviewFileTreeRows";
import { buildReviewSectionMenu } from "./review-section-menu";
import { reportShowcaseSceneRendered } from "../showcase/showcaseRenderSignal";
import { useSelectWorkspaceDetail } from "../layout/workspace/useSelectWorkspaceDetail";
import type { useHideTestFilesPreference } from "../pull-requests/usePullRequestFileFilter";

function ReviewHeader(
  props: Parameters<typeof useReviewHeaderPresentation>[0] & {
    readonly sectionMenu: ReturnType<typeof buildReviewSectionMenu>;
    readonly showSectionToolbar: boolean;
    readonly showChangedFilesToggle: boolean;
    /** Switches this page between the diffs and the file tree; null where the tree is a pane. */
    readonly fileTreeToggle: { readonly shown: boolean; readonly onPress: () => void } | null;
    readonly selectedRepositoryKey: string | null;
    readonly onSelectRepository: (key: string | null) => void;
    readonly fileFilter: ReturnType<typeof useHideTestFilesPreference>;
    readonly onSelectSection: (sectionId: string) => void;
    readonly guardBack: boolean;
    readonly onReturnToThread: () => void;
  },
) {
  const { toggleAuxiliaryPane } = useAdaptiveWorkspaceLayout();
  const { panes } = useWorkspacePaneState();
  const presentation = useReviewHeaderPresentation(props);
  const gt = useGT();
  const sectionAction = (section: ReviewSectionItem | null, title: string): AppBarMenuItem => ({
    id: section ? `section:${section.id}` : `unavailable:${title}`,
    title,
    disabled: section === null,
    selected: section !== null && section.id === props.selectedSection?.id,
    onPress: () => {
      if (section) props.onSelectSection(section.id);
    },
  });
  return (
    <AppBar
      title={presentation.title}
      subtitle={presentation.subtitle}
      onBack={props.onReturnToThread}
      guardBack={props.guardBack}
      hideBottomBorder
      backInSplitView={{ accessibilityLabel: gt`Back to chat`, icon: "chevron.left" }}
      actions={
        props.showChangedFilesToggle
          ? [
              {
                accessibilityLabel: panes.auxiliaryPaneVisible
                  ? gt`Hide changed files`
                  : gt`Show changed files`,
                icon: "sidebar.right",
                selected: panes.auxiliaryPaneVisible,
                onPress: toggleAuxiliaryPane,
              },
            ]
          : props.fileTreeToggle
            ? [
                {
                  accessibilityLabel: props.fileTreeToggle.shown
                    ? gt`Hide file tree`
                    : gt`Show file tree`,
                  icon: "list.bullet.indent",
                  selected: props.fileTreeToggle.shown,
                  onPress: props.fileTreeToggle.onPress,
                },
              ]
            : undefined
      }
      menus={[
        ...(presentation.gitMenu ? [presentation.gitMenu] : []),
        ...(props.showSectionToolbar
          ? [
              {
                title: gt`Select diff`,
                icon: presentation.menuIcon,
                items: [
                  {
                    id: "sections",
                    inline: true,
                    items: [
                      sectionAction(
                        props.sectionMenu.branchChanges,
                        gt({ context: "diff section: branch changes" })`Changes`,
                      ),
                      sectionAction(
                        props.sectionMenu.workingTree,
                        gt({ context: "diff section: working tree" })`Uncommitted`,
                      ),
                      sectionAction(props.sectionMenu.latestTurn, gt`Latest turn`),
                    ],
                  },
                  {
                    id: "files",
                    inline: true,
                    items: [
                      {
                        id: "hide-tests",
                        title: gt`Hide test files`,
                        icon: "line.3.horizontal.decrease",
                        selected: props.fileFilter.hideTestFiles,
                        onPress: props.fileFilter.toggle,
                      },
                    ],
                  },
                  ...(props.sectionMenu.turns.length > 0
                    ? [
                        {
                          id: "turns",
                          title: gt({ context: "agent turn, diff section menu" })`Turn`,
                          items: props.sectionMenu.turns.map((section) => ({
                            id: `section:${section.id}`,
                            title: section.title,
                            subtitle: section.subtitle ?? undefined,
                            selected: section.id === props.selectedSection?.id,
                            onPress: () => props.onSelectSection(section.id),
                          })),
                        },
                      ]
                    : []),
                  ...(props.selectedSection?.repositoryGroups
                    ? [
                        {
                          id: "repositories",
                          title: gt`Repository`,
                          items: [
                            {
                              id: "repository:all",
                              title: gt`All repositories`,
                              selected: props.selectedRepositoryKey === null,
                              onPress: () => props.onSelectRepository(null),
                            },
                            ...props.selectedSection.repositoryGroups.map((group) => ({
                              id: `repository:${group.key}`,
                              title: group.name,
                              subtitle: group.relativePath || undefined,
                              selected: group.key === props.selectedRepositoryKey,
                              onPress: () => props.onSelectRepository(group.key),
                            })),
                          ],
                        },
                      ]
                    : []),
                  ...(presentation.refreshAction ? [presentation.refreshAction] : []),
                ],
              },
            ]
          : []),
      ]}
    />
  );
}

const SHOWCASE_ENABLED = process.env.EXPO_PUBLIC_SHOWCASE === "1";

const ReviewNotice = function ReviewNotice(props: { readonly notice: string }) {
  return (
    <ContentBand tone="warning">
      <Text className="text-xs font-t3-bold uppercase text-warning-foreground">
        <T>Partial diff</T>
      </Text>
      <Text className="text-xs leading-normal text-warning-foreground">{props.notice}</Text>
    </ContentBand>
  );
};

export function ReviewSelectionActionBar(props: {
  readonly bottomInset: number;
  readonly action: ReviewSelectionActionState | null;
  readonly onClear: () => void;
}) {
  const gt = useGT();
  const action = props.action;
  if (!action) {
    return null;
  }

  if (!action.onOpenComment && !action.onQuote) {
    return (
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: 18,
          right: 18,
          bottom: Math.max(props.bottomInset, 10) + 18,
          flexDirection: "row",
          justifyContent: "center",
          gap: 10,
        }}
      >
        <View className="h-12 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary px-5">
          <SymbolView
            name="line.3.horizontal.decrease.circle"
            size={16}
            tintColorClassName="accent-primary-foreground"
            type="monochrome"
          />
          <Text className="text-base font-t3-bold text-primary-foreground">{action.title}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Clear line selection`}
          className="h-12 w-12 items-center justify-center rounded-full bg-primary"
          onPress={props.onClear}
        >
          <SymbolView
            name="xmark"
            size={16}
            tintColorClassName="accent-primary-foreground"
            type="monochrome"
          />
        </Pressable>
      </View>
    );
  }

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        left: 16,
        right: 16,
        bottom: Math.max(props.bottomInset, 10) + 14,
      }}
    >
      <View className="gap-2.5 rounded-[22px] border border-border bg-card p-3">
        <View className="flex-row items-center gap-2 pl-1">
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            <Text className="font-mono text-xs font-t3-bold text-foreground" numberOfLines={1}>
              {action.title}
            </Text>
            {action.subtitle ? (
              <Text className="min-w-0 flex-1 text-xs text-foreground-muted" numberOfLines={1}>
                {action.subtitle}
              </Text>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Clear line selection`}
            hitSlop={8}
            className="h-7 w-7 items-center justify-center rounded-full bg-subtle-strong"
            onPress={props.onClear}
          >
            <SymbolView
              name="xmark"
              size={12}
              tintColorClassName="accent-foreground-muted"
              type="monochrome"
            />
          </Pressable>
        </View>

        <View className="flex-row gap-2">
          {action.onQuote ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Quote selection in composer`}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-primary px-4"
              onPress={action.onQuote}
            >
              <SymbolView
                name="quote.bubble"
                size={15}
                tintColorClassName="accent-primary-foreground"
                type="monochrome"
              />
              <Text className="text-sm font-t3-bold text-primary-foreground">
                {gt({ context: "verb, quotes selected code into the prompt" })`Quote`}
              </Text>
            </Pressable>
          ) : null}
          {action.onOpenComment ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={gt`Comment on selection`}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full border border-border bg-sheet px-4"
              onPress={action.onOpenComment}
            >
              <SymbolView
                name="text.bubble"
                size={15}
                tintColorClassName="accent-foreground"
                type="monochrome"
              />
              <Text className="text-sm font-t3-bold text-foreground">
                {gt({ context: "verb, adds a comment on selected code" })`Comment`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const ReviewFileNavigatorRow = function ReviewFileNavigatorRow(props: {
  readonly file: ReviewNavigatorFile;
  readonly selected: boolean;
  readonly viewed: boolean;
  readonly onSelectFile: (fileId: string | null) => void;
}) {
  const { file, selected, onSelectFile } = props;
  const handlePress = () => {
    onSelectFile(selected ? null : file.id);
  };

  return (
    <PaneListItem selected={selected} onPress={handlePress}>
      <Text
        className={
          selected
            ? "text-xs font-t3-bold text-foreground"
            : props.viewed
              ? "text-xs font-t3-medium text-foreground-secondary opacity-60"
              : "text-xs font-t3-medium text-foreground-secondary"
        }
        numberOfLines={2}
      >
        {file.path}
      </Text>
      <View className="mt-1 flex-row">
        <ReviewFileStats file={file} viewed={props.viewed} />
      </View>
    </PaneListItem>
  );
};

interface ReviewFileNavigatorHandle {
  readonly setVisibleFile: (fileId: string | null) => void;
}

interface ReviewFileNavigatorProps {
  readonly files: ReadonlyArray<ReviewNavigatorFile>;
  readonly viewedFileIds: ReadonlySet<string>;
  readonly sectionId: string | null;
  readonly tree: ReviewFileTreeState;
  readonly onSelectFile: (fileId: string | null) => void;
  readonly onOpenFromTree: (fileId: string) => void;
  readonly ref?: Ref<ReviewFileNavigatorHandle>;
}

function ReviewFileNavigator({
  files,
  viewedFileIds,
  sectionId,
  tree,
  onSelectFile,
  onOpenFromTree,
  ref,
}: ReviewFileNavigatorProps) {
  const [fileSelection, setFileSelection] = useState<{
    readonly sectionId: string | null;
    readonly fileId: string | null;
  }>({ sectionId: null, fileId: null });
  const availableFileIds = files.map((file) => file.id);
  const selectedFileId = resolveSelectedReviewFileId({
    selection: fileSelection,
    sectionId,
    availableFileIds,
  });

  useImperativeHandle(
    ref,
    () => ({
      setVisibleFile: (fileId) => {
        if (fileId !== null && !availableFileIds.includes(fileId)) {
          return;
        }
        setFileSelection((current) => {
          if (current.sectionId === sectionId && current.fileId === fileId) {
            return current;
          }
          return { sectionId, fileId };
        });
      },
    }),
    [availableFileIds, sectionId],
  );

  const handleSelectFile = (fileId: string | null) => {
    setFileSelection({ sectionId, fileId });
    onSelectFile(fileId);
  };
  const gt = useGT();
  const topInset = useContentTopInset();
  const listRef = useRef<LegendListRef>(null);

  const renderFile = ({ item }: { readonly item: ReviewNavigatorFile }) => (
    <ReviewFileNavigatorRow
      file={item}
      selected={selectedFileId === item.id}
      viewed={viewedFileIds.has(item.id)}
      onSelectFile={handleSelectFile}
    />
  );

  return (
    <SheetPane>
      <AppBar
        title={gt`Changed files`}
        subtitle={gt`${plural(
          { count: files.length },
          {
            one: gtPart`${{ count: files.length }} file`,
            other: gtPart`${{ count: files.length }} files`,
          },
        )}`}
        hideBottomBorder
        actions={[
          {
            accessibilityLabel: tree.enabled ? gt`Hide file tree` : gt`Show file tree`,
            icon: "list.bullet.indent",
            selected: tree.enabled,
            onPress: tree.toggle,
          },
        ]}
      />
      <ScreenContent insetHorizontal>
        <ReviewFileFilter files={files} tree={tree} topInset={topInset} listRef={listRef}>
          {(shownFiles) =>
            tree.enabled ? (
              <ReviewFileTree
                listRef={listRef}
                files={shownFiles}
                viewedFileIds={viewedFileIds}
                tree={tree}
                selectedFileId={selectedFileId}
                onSelectFile={(fileId) => {
                  setFileSelection({ sectionId, fileId });
                  onOpenFromTree(fileId);
                }}
              />
            ) : (
              <LegendList
                ref={listRef}
                renderScrollComponent={NativeScrollView}
                data={shownFiles}
                // Rows keep their callback until extraData changes; it reads collapsed files.
                extraData={[selectedFileId, viewedFileIds, handleSelectFile]}
                keyExtractor={(file) => file.id}
                estimatedItemSize={64}
                recycleItems
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                contentInsetAdjustmentBehavior="automatic"
                contentContainerStyle={{ paddingHorizontal: 8, paddingVertical: 8 }}
                renderItem={renderFile}
              />
            )
          }
        </ReviewFileFilter>
      </ScreenContent>
    </SheetPane>
  );
}

type ReviewSheetProps = StaticScreenProps<{
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}>;

export function ReviewSheet(props: ReviewSheetProps) {
  const gt = useGT();
  const reduceMotion = useReduceMotionEnabled();
  const { nativeReviewDiffStyle } = useAppearanceCodeSurface();
  const { panes } = useWorkspacePaneState();
  const navigation = useNavigation();
  const selectDetail = useSelectWorkspaceDetail();
  const insets = useSafeAreaInsets();
  const { themeAppearance: selectedTheme } = useAppearancePreferences();
  const { environmentId, threadId } = props.route.params;
  const environment = useEnvironmentPresentation(environmentId);
  const retryEnvironment = useRetryEnvironment();
  const isEnvironmentReady = environment.presentation?.connection.phase === "connected";
  const { draftMessage, draftContext } = useThreadDraftForThread({ environmentId, threadId });
  const reviewCache = useReviewCacheForThread({ environmentId, threadId });
  const { selectedThreadCwd } = useSelectedThreadWorktree();
  const topContentInset = useContentTopInset();
  const bottomContentInset = useSheetContentBottomInset();

  const {
    error,
    reviewSections,
    selectedSection,
    refreshSelectedSection,
    selectSection,
    isSelectedSectionPending,
  } = useReviewSections({
    enabled: isEnvironmentReady,
    environmentId,
    threadId,
    reviewCache,
  });
  useReviewDiffPrewarming({
    threadKey: reviewCache.threadKey,
    sections: reviewSections,
    selectedSectionId: selectedSection?.id ?? null,
  });
  const [repositorySelection, setRepositorySelection] = useState<{
    readonly sectionId: string;
    readonly key: string;
  } | null>(null);
  const repositoryGroups = selectedSection?.repositoryGroups;
  const selectedRepository =
    repositorySelection !== null && repositorySelection.sectionId === selectedSection?.id
      ? (repositoryGroups?.find((group) => group.key === repositorySelection.key) ?? null)
      : null;
  const {
    headerDiffSummary,
    nativeReviewDiffData,
    parsedDiff,
    allFiles,
    fileFilter,
    pendingReviewCommentCount,
    loadVisibleFile,
    expandHiddenLines,
    isPending: areFilePatchesPending,
  } = useReviewDiffData({
    threadKey: reviewCache.threadKey,
    environmentId,
    cwd: selectedThreadCwd,
    selectedSection,
    draftMessage,
    draftContext,
    repositoryFilter:
      selectedRepository === null || repositoryGroups === undefined
        ? null
        : {
            folder: selectedRepository.relativePath,
            folders: repositoryGroups.map((group) => group.relativePath).join("\0"),
          },
  });
  // Expo may return null before registration or in older binaries; use the fallback.
  const NativeReviewDiffView = resolveNativeReviewDiffView();
  const nativeReviewDiffViewRef = useRef<NativeReviewDiffViewHandle>(null);
  const showcasedReviewDrawRef = useRef<string | null>(null);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const handlePullToRefresh = async () => {
    setIsPullRefreshing(true);
    await refreshSelectedSection();
    setIsPullRefreshing(false);
  };
  const isRefreshing = isPullRefreshing || isSelectedSectionPending || areFilePatchesPending;
  const isFallbackLoadingStatus =
    selectedSection?.isLoading === true && selectedSection.diff === null && !error;
  // A refresh that starts programmatically adds its height to the native top inset and
  // subtracts it when it ends. If topContentInset changes in between, the inset ends up
  // short and the content sits under the header, so the fallback ScrollView starts over.
  const [fallbackInset, setFallbackInset] = useState(topContentInset);
  const [fallbackScrollViewKey, setFallbackScrollViewKey] = useState(0);
  if (fallbackInset !== topContentInset) {
    setFallbackInset(topContentInset);
    if (isRefreshing) setFallbackScrollViewKey((key) => key + 1);
  }
  const reviewFileNavigatorRef = useRef<ReviewFileNavigatorHandle>(null);
  const reviewFiles = parsedDiff.kind === "files" ? parsedDiff.files : [];
  // Hidden files keep their viewed and expanded state for when they are shown again.
  const sectionId = selectedSection?.id ?? "";
  const viewedFiles = useAtomValue(reviewViewedFilesAtom({ environmentId, threadId }));
  const setFileViewed = useAtomCommand(setReviewFileViewed);
  const { collapsedFileIds, toggleExpandedFile, toggleViewedFile, viewedFileIds } =
    useReviewFileVisibility({
      files: allFiles,
      expansion: reviewCache.expansionBySection[sectionId],
      viewedRevisions: viewedFiles[sectionId],
      onExpansionChange: (fileKey, expanded) => {
        if (reviewCache.threadKey) {
          setReviewFileExpanded(reviewCache.threadKey, sectionId, fileKey, expanded);
        }
      },
      onViewedChange: (fileKey, revision) =>
        void setFileViewed({ environmentId, threadId, sectionId, fileKey, revision }),
    });
  const viewedFileIdSet = new Set(viewedFileIds);
  const viewedCount = nativeReviewDiffData.files.filter((file) =>
    viewedFileIdSet.has(file.id),
  ).length;
  const [toast, setToast] = useState<{
    readonly message: string;
    readonly tone: "default" | "warning";
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- auto-dismisses the toast after a short delay
  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), toast.tone === "warning" ? 4000 : 2200);
    return () => clearTimeout(timer);
  }, [toast]);
  const commentSelection = useReviewCommentSelectionController({
    environmentId,
    threadId,
    selectedSection,
    nativeReviewDiffData,
    onQuoted: () => setToast({ message: gt`Quoted in draft`, tone: "default" }),
  });
  const selectionBottomInset =
    commentSelection.selectionAction === null
      ? 0
      : commentSelection.selectionAction.onQuote || commentSelection.selectionAction.onOpenComment
        ? 128
        : 80;
  const effectiveBottomContentInset = bottomContentInset + selectionBottomInset;
  const reviewContentKey = selectedSection
    ? `${selectedSection.id}:${selectedRepository?.key ?? ""}`
    : null;
  const fileTree = useReviewFileTree(reviewCache.threadKey);
  const fileTreeListRef = useRef<LegendListRef>(null);
  // The file last opened from the tree, by path as ids change on refresh, and whether it still shows.
  const [treeVisit, setTreeVisit] = useState<{
    readonly contentKey: string | null;
    readonly path: string;
    readonly reading: boolean;
  } | null>(null);
  if (treeVisit !== null && treeVisit.contentKey !== reviewContentKey) setTreeVisit(null);
  const visitedFileId =
    nativeReviewDiffData.files.find((file) => file.path === treeVisit?.path)?.id ?? null;
  const openedPath =
    fileTree.enabled && treeVisit?.reading && visitedFileId !== null ? treeVisit.path : null;

  const parsedDiffNotice =
    parsedDiff.kind === "files" || parsedDiff.kind === "raw" ? parsedDiff.notice : null;
  const hasCachedSelectedDiff = selectedSection?.diff != null;
  const hasAnyCachedDiff = reviewSections.some((section) => section.diff != null);
  const sectionMenu = buildReviewSectionMenu(reviewSections);
  const { showConnectionNotice, showSectionToolbar } = resolveReviewAvailability({
    hasEnvironmentPresentation: environment.isReady,
    isEnvironmentConnected: isEnvironmentReady,
    hasCachedSelectedDiff,
    hasAnyCachedDiff,
  });
  const showChangedFilesPane =
    !showConnectionNotice &&
    selectedSection !== null &&
    parsedDiff.kind === "files" &&
    NativeReviewDiffView !== null;
  const showChangedFilesToggle = panes.supportsAuxiliaryPane && showChangedFilesPane;

  const allFilesHidden = reviewFiles.length === 0 && fileFilter.hiddenCount > 0;
  // Without a column for the changed files, the tree takes the page and leads on to the diffs.
  const treeTakesPage = fileTree.enabled && showChangedFilesPane && !panes.supportsAuxiliaryPane;
  const readingFromTree = treeTakesPage && openedPath !== null;
  const treeShown = treeTakesPage && !readingFromTree && !allFilesHidden;

  const shownDiffData = useMemo(() => {
    if (treeShown) return { ...nativeReviewDiffData, files: [], rows: [] };
    if (openedPath === null) return nativeReviewDiffData;
    const files = nativeReviewDiffData.files.filter((file) => file.path === openedPath);
    const fileIds = new Set<string | undefined>(files.map((file) => file.id));
    const rows = nativeReviewDiffData.rows.filter((row) => fileIds.has(row.fileId));
    return { ...nativeReviewDiffData, files, rows };
  }, [nativeReviewDiffData, openedPath, treeShown]);
  const shownDiffKey = openedPath === null ? reviewContentKey : `${reviewContentKey}:${openedPath}`;
  const nativeBridge = useNativeReviewDiffBridge({
    threadKey: reviewCache.threadKey,
    sectionId: shownDiffKey,
    diff: selectedSection?.diff,
    data: shownDiffData,
    collapsedFileIds,
    viewedFileIds,
    selectedRowIds: commentSelection.selectedRowIds,
    canHighlight: parsedDiff.kind === "files",
  });
  const showcaseReviewKey =
    SHOWCASE_ENABLED && parsedDiff.kind === "files" && selectedSection
      ? `${reviewCache.threadKey}:${selectedSection.id}:${nativeBridge.tokensResetKey}:${nativeBridge.themeId}`
      : null;
  const handleNativeDebug = (event: NativeSyntheticEvent<Record<string, unknown>>) => {
    nativeBridge.onDebug(event);
    if (
      showcaseReviewKey === null ||
      showcasedReviewDrawRef.current === showcaseReviewKey ||
      !isNativeReviewDiffDrawEvent(event.nativeEvent)
    ) {
      return;
    }
    showcasedReviewDrawRef.current = showcaseReviewKey;
    reportShowcaseSceneRendered({ scene: "review", themeId: nativeBridge.themeId });
  };

  const handleSelectRepository = (key: string | null) => {
    commentSelection.clearSelection();
    setRepositorySelection(
      key === null || !selectedSection ? null : { sectionId: selectedSection.id, key },
    );
  };
  const revealFile = (fileId: string | null) => {
    loadVisibleFile(fileId, true);
    commentSelection.clearSelection();
    if (fileId !== null && collapsedFileIds.includes(fileId)) {
      toggleExpandedFile(fileId);
    }
  };
  /** Shows one file's diff alone; from the tree beside it, picking that file again shows them all. */
  const handleOpenFromTree = (fileId: string) => {
    const path = nativeReviewDiffData.files.find((file) => file.id === fileId)?.path;
    if (path === undefined) return;
    revealFile(fileId);
    setTreeVisit(
      path === openedPath ? null : { contentKey: reviewContentKey, path, reading: true },
    );
  };
  const handleSelectFile = async (fileId: string | null) => {
    revealFile(fileId);
    const nativeView = nativeReviewDiffViewRef.current;
    if (!nativeView) return;
    const result = await settlePromise(() =>
      fileId === null
        ? nativeView.scrollToTop(!reduceMotion)
        : nativeView.scrollToFile(fileId, !reduceMotion),
    );
    if (AsyncResult.isFailure(result)) {
      console.error("[review] Failed to navigate to diff file", squashAtomCommandFailure(result));
    }
  };
  const handleVisibleFileChange = (
    event: NativeSyntheticEvent<{ readonly fileId?: string | null }>,
  ) => {
    loadVisibleFile(event.nativeEvent.fileId ?? null, false, new Set(collapsedFileIds));
    reviewFileNavigatorRef.current?.setVisibleFile(event.nativeEvent.fileId ?? null);
  };
  const renderInspector = () => (
    <ReviewFileNavigator
      ref={reviewFileNavigatorRef}
      files={nativeReviewDiffData.files}
      sectionId={selectedSection?.id ?? null}
      viewedFileIds={viewedFileIdSet}
      tree={fileTree}
      onSelectFile={(fileId) => void handleSelectFile(fileId)}
      onOpenFromTree={handleOpenFromTree}
    />
  );

  const handleNativeToggleFile = (event: NativeSyntheticEvent<{ readonly fileId?: string }>) => {
    const { fileId } = event.nativeEvent;
    if (fileId) {
      loadVisibleFile(fileId, true);
      toggleExpandedFile(fileId);
    }
  };

  const handleExpandHunk = async (
    event: NativeSyntheticEvent<{
      readonly rowId?: string;
      readonly fileId?: string;
      readonly direction?: ReviewExpandDirection;
    }>,
  ) => {
    const { rowId, fileId, direction } = event.nativeEvent;
    const file = reviewFiles.find((candidate) => candidate.id === fileId);
    const row = file?.rows.find((candidate) => nativeReviewRowId(file.id, candidate) === rowId);
    if (!file || row?.kind !== "hunk" || !row.hidden || !direction) return;
    // A range picked before its file grew would end on the wrong line.
    commentSelection.clearSelection();
    const problem = await expandHiddenLines(file, row.hidden, direction);
    if (problem) setToast({ message: problem, tone: "warning" });
  };

  const returnToTree = () => {
    commentSelection.clearSelection();
    setTreeVisit((current) => current && { ...current, reading: false });
  };
  const viewedSummary = (viewed: number) =>
    gt`${{ viewed }} of ${{ total: nativeReviewDiffData.files.length }} viewed`;
  const handleNativeToggleViewedFile = (
    event: NativeSyntheticEvent<{ readonly fileId?: string }>,
  ) => {
    const { fileId } = event.nativeEvent;
    if (!fileId || !toggleViewedFile(fileId)) return;
    if (openedPath === null) {
      // The files moving up as this one folds may not have loaded yet.
      loadVisibleFile(fileId, false, new Set([...collapsedFileIds, fileId]));
      return;
    }
    // Done with the one file on screen, so the next one left to view in the tree takes its place.
    const files = reviewFilesInTreeOrder(
      filterReviewFiles(nativeReviewDiffData.files, fileTree.filter),
    );
    const index = files.findIndex((file) => file.id === fileId);
    const next = [...files.slice(index + 1), ...files.slice(0, index)].find(
      (file) => !viewedFileIdSet.has(file.id),
    );
    if (next) handleOpenFromTree(next.id);
    else returnToTree();
    setToast({ message: viewedSummary(viewedCount + 1), tone: "default" });
  };

  const handleRetryEnvironment = () => {
    void retryEnvironment(environmentId);
  };
  const handleReturnToThread = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    selectDetail({
      name: "Thread",
      params: { environmentId: String(environmentId), threadId: String(threadId) },
    });
  };
  const androidHeaderSubtitle = [
    selectedSection?.title,
    selectedRepository?.name,
    headerDiffSummary.additions,
    headerDiffSummary.deletions,
    viewedCount > 0 ? viewedSummary(viewedCount) : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");

  usePreventRemove(readingFromTree, ({ data }) => {
    returnToTree();
    // Only Back stops at the tree; leaving for another page goes through.
    if (data.action.type !== "GO_BACK" && data.action.type !== "POP") {
      navigation.dispatch(data.action);
    }
  });
  const listHeader = (() => {
    const children: ReactElement[] = [];

    if (error) {
      children.push(
        <ContentBand key="review-error">
          <Text className="text-sm font-t3-bold text-foreground">
            <T>Review unavailable</T>
          </Text>
          <Text className="text-xs leading-normal text-foreground-muted">{error}</Text>
        </ContentBand>,
      );
    }

    if (parsedDiffNotice) {
      children.push(<ReviewNotice key="review-notice" notice={parsedDiffNotice} />);
    }

    if (selectedSection?.unlistedRepositories) {
      children.push(
        <ContentBand key="review-unlisted-repositories">
          <Text className="text-xs leading-normal text-foreground-muted">
            <T>
              This turn's changes in <Var>{selectedSection.unlistedRepositories.join(", ")}</Var>{" "}
              cannot be listed.
            </T>
          </Text>
        </ContentBand>,
      );
    }

    if (allFilesHidden) {
      children.push(
        <EmptyState
          key="review-tests-hidden"
          title={gt`Only test files changed`}
          detail={gt`Test files are hidden from this review.`}
          action={
            <Button label={gt`Show test files`} tone="contrast" onPress={fileFilter.showAll} />
          }
          variant="plain"
        />,
      );
    }

    if (children.length === 0) {
      return null;
    }

    return <>{children}</>;
  })();
  const headerSubtitle = [
    selectedRepository?.name,
    headerDiffSummary.additions,
    headerDiffSummary.deletions,
    viewedCount > 0 ? viewedSummary(viewedCount) : null,
    pendingReviewCommentCount > 0
      ? gt`${plural(
          { count: pendingReviewCommentCount },
          {
            one: gtPart`${{ count: pendingReviewCommentCount }} comment`,
            other: gtPart`${{ count: pendingReviewCommentCount }} comments`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const headerTitleText = selectedSection?.title ?? gt`Review changes`;

  return (
    <>
      {showChangedFilesPane ? (
        <Inspector
          revealKey={`${environmentId}:${threadId}`}
          content={{ active: "changes", panes: [{ key: "changes", render: renderInspector }] }}
        />
      ) : null}
      <ReviewHeader
        environmentId={environmentId}
        threadId={threadId}
        title={headerTitleText}
        subtitle={headerSubtitle}
        androidSubtitle={androidHeaderSubtitle}
        selectedThreadCwd={selectedThreadCwd}
        sectionMenu={sectionMenu}
        selectedSection={selectedSection}
        showSectionToolbar={showSectionToolbar}
        showChangedFilesToggle={showChangedFilesToggle}
        fileTreeToggle={
          showChangedFilesPane && !panes.supportsAuxiliaryPane
            ? { shown: treeShown, onPress: readingFromTree ? returnToTree : fileTree.toggle }
            : null
        }
        guardBack={readingFromTree}
        selectedRepositoryKey={selectedRepository?.key ?? null}
        onSelectRepository={handleSelectRepository}
        fileFilter={fileFilter}
        onRefresh={handlePullToRefresh}
        onSelectSection={selectSection}
        onReturnToThread={readingFromTree ? returnToTree : handleReturnToThread}
      />

      <ScreenContent>
        <View className="flex-1 bg-sheet">
          {showConnectionNotice ? (
            <View className="flex-1" style={{ paddingTop: topContentInset }}>
              <EnvironmentConnectionNotice
                environmentLabel={
                  environment.presentation?.entry.target.label ??
                  gt({ context: "fallback name for a server" })`Environment`
                }
                connection={
                  environment.presentation?.connection ?? {
                    phase: "available",
                    error: null,
                    traceId: null,
                  }
                }
                resource="review"
                onRetry={handleRetryEnvironment}
              />
            </View>
          ) : selectedSection &&
            parsedDiff.kind === "files" &&
            NativeReviewDiffView &&
            !allFilesHidden ? (
            <View
              className="flex-1"
              style={{
                backgroundColor: nativeBridge.theme.background,
              }}
            >
              <View
                className="min-w-0 flex-1"
                style={listHeader ? { paddingTop: topContentInset } : undefined}
              >
                {listHeader}
                <View className="min-w-0 flex-1" collapsable={false}>
                  {treeShown ? (
                    <View style={StyleSheet.absoluteFill} className="bg-sheet">
                      <ReviewFileFilter
                        files={nativeReviewDiffData.files}
                        tree={fileTree}
                        topInset={listHeader ? 0 : topContentInset}
                        listRef={fileTreeListRef}
                      >
                        {(files) => (
                          <ReviewFileTree
                            listRef={fileTreeListRef}
                            files={files}
                            viewedFileIds={viewedFileIdSet}
                            tree={fileTree}
                            selectedFileId={visitedFileId}
                            onSelectFile={handleOpenFromTree}
                            bottomInset={bottomContentInset}
                            refreshControl={
                              <RefreshControl
                                refreshing={isPullRefreshing}
                                onRefresh={() => void handlePullToRefresh()}
                              />
                            }
                          />
                        )}
                      </ReviewFileFilter>
                    </View>
                  ) : (
                    // oxlint-disable-next-line react/static-components -- The resolver returns a cached native component with stable identity.
                    <NativeReviewDiffView
                      collapsable={false}
                      testID="review-native-diff-view"
                      loadingFallback={
                        openedPath === null ? (
                          <View style={contentStatusContainerStyle}>
                            <ContentStatus loading detail={gt`Loading diff…`} />
                          </View>
                        ) : (
                          // One file draws too soon for a spinner to be more than a flash.
                          <View />
                        )
                      }
                      refreshing={
                        isPullRefreshing || isSelectedSectionPending || areFilePatchesPending
                      }
                      onPullToRefresh={() => void handlePullToRefresh()}
                      style={StyleSheet.absoluteFill}
                      appearanceScheme={selectedTheme}
                      collapsedFileIdsJson={nativeBridge.collapsedFileIdsJson}
                      collapsedCommentIdsJson={nativeBridge.collapsedCommentIdsJson}
                      contentResetKey={`${reviewCache.threadKey}:${shownDiffKey}`}
                      contentWidth={NATIVE_REVIEW_DIFF_CONTENT_WIDTH}
                      contentInsetTop={listHeader ? 0 : topContentInset}
                      contentInsetBottom={effectiveBottomContentInset}
                      nativeViewRef={nativeReviewDiffViewRef}
                      rowHeight={nativeReviewDiffStyle.rowHeight}
                      rowsJson={nativeBridge.rowsJson}
                      selectedRowIdsJson={nativeBridge.selectedRowIdsJson}
                      styleJson={nativeBridge.styleJson}
                      themeJson={nativeBridge.themeJson}
                      tokensPatchJson={nativeBridge.tokensPatchJson}
                      tokensResetKey={nativeBridge.tokensResetKey}
                      viewedFileIdsJson={nativeBridge.viewedFileIdsJson}
                      onDebug={handleNativeDebug}
                      onPressLine={commentSelection.onPressLine}
                      onVisibleFileChange={handleVisibleFileChange}
                      onToggleComment={nativeBridge.onToggleComment}
                      onToggleFile={handleNativeToggleFile}
                      onExpandHunk={(event) => void handleExpandHunk(event)}
                      onToggleViewedFile={handleNativeToggleViewedFile}
                    />
                  )}
                </View>
              </View>
            </View>
          ) : (
            <ScrollView
              key={fallbackScrollViewKey}
              contentContainerStyle={
                parsedDiff.kind === "empty" || !selectedSection
                  ? contentStatusContainerStyle
                  : undefined
              }
              contentInsetAdjustmentBehavior="never"
              contentInset={{ top: topContentInset, bottom: effectiveBottomContentInset }}
              contentOffset={{ x: 0, y: -topContentInset }}
              automaticallyAdjustsScrollIndicatorInsets={false}
              scrollIndicatorInsets={{ top: topContentInset, bottom: effectiveBottomContentInset }}
              showsVerticalScrollIndicator={false}
              className="flex-1"
              refreshControl={
                // Fallback and empty states need refresh controls; only Android has an explicit refresh menu.
                // While "Loading diff…" shows, a second spinner above it would push it down.
                <RefreshControl
                  refreshing={isPullRefreshing || (isRefreshing && !isFallbackLoadingStatus)}
                  onRefresh={() => void handlePullToRefresh()}
                />
              }
            >
              {listHeader}
              {!selectedSection ? (
                error ? null : (
                  <ContentStatus
                    title={gt`No review diffs`}
                    detail={gt`This thread has no ready turn diffs and the worktree diff is empty.`}
                  />
                )
              ) : error && selectedSection.diff === null ? null : isFallbackLoadingStatus ? (
                <ContentStatus loading detail={gt`Loading diff…`} />
              ) : parsedDiff.kind === "empty" ? (
                <ContentStatus
                  title={gt`No changes`}
                  detail={selectedSection.subtitle ?? gt`This diff is empty.`}
                />
              ) : parsedDiff.kind === "raw" ? (
                <ContentBand spacing="roomy">
                  <Text className="text-xs leading-normal text-foreground-muted">
                    {parsedDiff.reason}
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false}>
                    <Text selectable className="font-mono text-xs leading-relaxed text-foreground">
                      {parsedDiff.text}
                    </Text>
                  </ScrollView>
                </ContentBand>
              ) : parsedDiff.kind === "files" && !allFilesHidden ? (
                <ContentBand spacing="roomy">
                  <Text className="text-xs leading-normal text-foreground-muted">
                    <T>Native diff view unavailable. Showing the raw patch.</T>
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} bounces={false}>
                    <Text selectable className="font-mono text-xs leading-relaxed text-foreground">
                      {selectedSection?.diff ?? ""}
                    </Text>
                  </ScrollView>
                </ContentBand>
              ) : null}
            </ScrollView>
          )}
          <ReviewSelectionActionBar
            bottomInset={insets.bottom}
            action={commentSelection.selectionAction}
            onClear={commentSelection.clearSelection}
          />
          {toast ? (
            <View
              pointerEvents="none"
              className="absolute inset-x-6 z-50"
              style={{ bottom: insets.bottom + 12 }}
            >
              <Toast
                message={toast.message}
                tone={toast.tone}
                singleLine={toast.tone === "default"}
              />
            </View>
          ) : null}
        </View>
      </ScreenContent>
    </>
  );
}
