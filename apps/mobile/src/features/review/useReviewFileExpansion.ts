import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";

import { reviewEnvironment } from "../../state/review";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  COLLAPSED_REVIEW_FILE,
  openReviewGap,
  reviewContentsMatchFile,
  splitReviewFileLines,
  type ReviewExpandDirection,
  type ReviewFileExpansion,
  type ReviewHiddenLines,
} from "./reviewDiffExpansion";
import type { ReviewRenderableFile, ReviewSectionItem } from "./reviewModel";

const NO_EXPANSIONS: ReadonlyMap<string, ReviewFileExpansion> = new Map();

/** The unchanged lines opened in a section's files, by path so they outlive a refresh. */
export function useReviewFileExpansion(input: {
  readonly environmentId: EnvironmentId | undefined;
  readonly cwd: string | null;
  readonly section: ReviewSectionItem | null;
}) {
  const { environmentId, cwd, section } = input;
  const gt = useGT();
  const loadContents = useAtomCommand(reviewEnvironment.diffFileContents, { reportFailure: false });
  const canLoad = useAtomValue(
    reviewEnvironment.diffFileContents.permissionAtom(environmentId ?? null),
  );
  const source = section?.source;
  const scope = JSON.stringify([environmentId, cwd, section?.id]);
  const [state, setState] = useState({ scope, byPath: NO_EXPANSIONS });
  const expansions = state.scope === scope ? state.byPath : NO_EXPANSIONS;
  const update = (path: string, change: (current: ReviewFileExpansion) => ReviewFileExpansion) =>
    setState((current) => {
      const byPath = current.scope === scope ? current.byPath : NO_EXPANSIONS;
      const next = change(byPath.get(path) ?? COLLAPSED_REVIEW_FILE);
      return { scope, byPath: new Map(byPath).set(path, next) };
    });

  /** Opens hidden lines, loading the file first if needed. Resolves to what went wrong, if anything. */
  const expand = async (
    file: ReviewRenderableFile,
    { gapStart, loading }: ReviewHiddenLines,
    direction: ReviewExpandDirection,
  ): Promise<string | null> => {
    if (!environmentId || !cwd || !source || loading) return null;
    const current = expansions.get(file.path);
    if (current?.contents && reviewContentsMatchFile(file, current.contents)) {
      update(file.path, (latest) => openReviewGap(latest, gapStart, direction));
      return null;
    }
    update(file.path, () => ({ ...COLLAPSED_REVIEW_FILE, loadingGap: gapStart }));
    const result = await loadContents({
      environmentId,
      input: {
        cwd,
        sourceKind: source.kind,
        changeType: file.changeType,
        baseRef: source.baseRef,
        headRef: source.headRef,
        oldPath: file.previousPath ?? file.path,
        newPath: file.path,
      },
    });
    const contents =
      result._tag === "Success"
        ? {
            oldLines: splitReviewFileLines(result.value.oldContents),
            newLines: splitReviewFileLines(result.value.newContents),
          }
        : null;
    if (contents === null || !reviewContentsMatchFile(file, contents)) {
      update(file.path, () => COLLAPSED_REVIEW_FILE);
      return contents === null
        ? gt`Could not load this file's unchanged lines.`
        : gt`This file changed since the diff was loaded. Refresh the diff to expand it.`;
    }
    update(file.path, () =>
      openReviewGap({ ...COLLAPSED_REVIEW_FILE, contents }, gapStart, direction),
    );
    return null;
  };

  return {
    /** Null where the host cannot supply the rest of a file, as for a past turn. */
    expansions: canLoad && source && !(source.truncated && !source.files) ? expansions : null,
    expand,
  };
}
