import { useCallback, useMemo } from "react";

import type { ReviewViewedRevisions } from "../../state/review-viewed-files";
import type { ReviewRenderableFile } from "./reviewModel";

type VisibleFile = Pick<ReviewRenderableFile, "id" | "path" | "revision">;

// File ids are scoped to one diff text, so a refresh renames every file. State is stored
// by path, which survives a refresh; the occurrence index keeps apart entries that share
// a path, such as the deletion and addition when a file becomes a symlink.
function reviewFileKeys(files: ReadonlyArray<VisibleFile>): ReadonlyMap<string, string> {
  const seen = new Map<string, number>();
  return new Map(
    files.map((file) => {
      const occurrence = seen.get(file.path) ?? 0;
      seen.set(file.path, occurrence + 1);
      return [file.id, `${occurrence}:${file.path}`];
    }),
  );
}

export function useReviewFileVisibility(input: {
  readonly files: ReadonlyArray<VisibleFile>;
  /** Files the reader opened or folded; the rest are open until viewed. */
  readonly expansion: Readonly<Record<string, boolean | undefined>> | undefined;
  readonly viewedRevisions: ReviewViewedRevisions | undefined;
  /** `undefined` goes back to following the viewed mark. */
  readonly onExpansionChange: (fileKey: string, expanded: boolean | undefined) => void;
  readonly onViewedChange: (fileKey: string, revision: string | null) => void;
}) {
  const { expansion, files, onExpansionChange, onViewedChange, viewedRevisions } = input;

  const keys = useMemo(() => reviewFileKeys(files), [files]);
  // A mark only counts for the revision it was made on, so a changed file asks for another look.
  const viewedFileIds = useMemo(
    () =>
      files
        .filter(
          (file) =>
            file.revision !== null && viewedRevisions?.[keys.get(file.id)!] === file.revision,
        )
        .map((file) => file.id),
    [files, keys, viewedRevisions],
  );
  const collapsedFileIds = useMemo(() => {
    const viewed = new Set(viewedFileIds);
    return files
      .filter((file) => !(expansion?.[keys.get(file.id)!] ?? !viewed.has(file.id)))
      .map((file) => file.id);
  }, [expansion, files, keys, viewedFileIds]);

  const toggleExpandedFile = useCallback(
    (fileId: string) => {
      const key = keys.get(fileId);
      if (key !== undefined) onExpansionChange(key, collapsedFileIds.includes(fileId));
    },
    [collapsedFileIds, keys, onExpansionChange],
  );

  /** Returns whether the file is viewed now. */
  const toggleViewedFile = useCallback(
    (fileId: string) => {
      const key = keys.get(fileId);
      const revision = files.find((file) => file.id === fileId)?.revision ?? null;
      // A file whose diff is still loading has nothing to mark yet.
      if (key === undefined || revision === null) return false;
      const viewed = !viewedFileIds.includes(fileId);
      onViewedChange(key, viewed ? revision : null);
      onExpansionChange(key, undefined);
      return viewed;
    },
    [files, keys, onExpansionChange, onViewedChange, viewedFileIds],
  );

  return { viewedFileIds, collapsedFileIds, toggleExpandedFile, toggleViewedFile };
}
