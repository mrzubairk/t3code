import type {
  ReviewRenderableFile,
  ReviewRenderableHunkRow,
  ReviewRenderableLineRow,
  ReviewRenderableRow,
} from "./reviewModel";

/** Lines one chevron tap reveals; a shorter gap opens whole. */
const REVIEW_EXPANSION_STEP = 20;
/** Git ends a hunk with this many unchanged lines unless the file ends first. */
const GIT_CONTEXT_LINES = 3;

export type ReviewExpandDirection = "up" | "down" | "all";

/** The unchanged lines a hunk row stands for. */
export interface ReviewHiddenLines {
  /** Names the gap whatever part of it is open: the line it starts at in the new file. */
  readonly gapStart: number;
  /** First line still hidden, in the new file. */
  readonly start: number;
  /** Null for the end of a file whose length is not known yet. */
  readonly count: number | null;
  /** `all` when one tap shows the whole gap. */
  readonly controls: "up" | "down" | "both" | "all";
  readonly loading: boolean;
}

export interface ReviewFileContents {
  readonly oldLines: ReadonlyArray<string>;
  readonly newLines: ReadonlyArray<string>;
}

interface OpenedGap {
  /** Lines shown after the hunk above the gap. */
  readonly fromStart: number;
  /** Lines shown before the hunk below the gap. */
  readonly fromEnd: number;
}

export interface ReviewFileExpansion {
  readonly contents: ReviewFileContents | null;
  readonly gaps: ReadonlyMap<number, OpenedGap>;
  readonly loadingGap: number | null;
}

export const COLLAPSED_REVIEW_FILE: ReviewFileExpansion = {
  contents: null,
  gaps: new Map(),
  loadingGap: null,
};

export function splitReviewFileLines(contents: string): ReadonlyArray<string> {
  const lines = contents.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Where the next row starts on each side. */
function positionsAfter(row: ReviewRenderableLineRow | undefined) {
  return {
    old: row ? row.oldPosition + (row.oldLineNumber === null ? 0 : 1) : 1,
    new: row ? row.newPosition + (row.newLineNumber === null ? 0 : 1) : 1,
  };
}

/** A checkout with Windows line endings keeps the CR that git leaves out of its patch. */
function sameLine(left: string | undefined, right: string | undefined): boolean {
  return left === right || left?.replace(/\r$/, "") === right?.replace(/\r$/, "");
}

/** False once the file changed under the diff: its hunks moved, or a line between them differs. */
export function reviewContentsMatchFile(
  file: ReviewRenderableFile,
  { oldLines, newLines }: ReviewFileContents,
): boolean {
  let end = positionsAfter(undefined);
  const unchangedUntil = (oldEnd: number, newEnd: number) => {
    if (oldEnd - end.old !== newEnd - end.new) return false;
    for (let offset = 0; offset < newEnd - end.new; offset += 1) {
      if (!sameLine(oldLines[end.old + offset - 1], newLines[end.new + offset - 1])) return false;
    }
    return true;
  };
  for (const row of file.rows) {
    if (row.kind !== "line") continue;
    if (
      !unchangedUntil(row.oldPosition, row.newPosition) ||
      (row.oldLineNumber !== null && !sameLine(oldLines[row.oldLineNumber - 1], row.content)) ||
      (row.newLineNumber !== null && !sameLine(newLines[row.newLineNumber - 1], row.content))
    ) {
      return false;
    }
    end = positionsAfter(row);
  }
  return unchangedUntil(oldLines.length + 1, newLines.length + 1);
}

export function openReviewGap(
  expansion: ReviewFileExpansion,
  gapStart: number,
  direction: ReviewExpandDirection,
): ReviewFileExpansion {
  const opened = expansion.gaps.get(gapStart) ?? { fromStart: 0, fromEnd: 0 };
  const gaps = new Map(expansion.gaps).set(gapStart, {
    fromStart:
      direction === "all"
        ? Infinity
        : opened.fromStart + (direction === "down" ? REVIEW_EXPANSION_STEP : 0),
    fromEnd: opened.fromEnd + (direction === "up" ? REVIEW_EXPANSION_STEP : 0),
  });
  return { ...expansion, gaps, loadingGap: null };
}

const expandedFiles = new WeakMap<
  ReviewRenderableFile,
  { readonly expansion: ReviewFileExpansion; readonly file: ReviewRenderableFile }
>();

/**
 * The file with its hunk headers standing for the unchanged lines around them, and the lines
 * opened so far in place. Hunks that touch lose the header between them.
 */
export function expandReviewFile(
  source: ReviewRenderableFile,
  requested: ReviewFileExpansion | undefined,
): ReviewRenderableFile {
  if (source.rows.length === 0 || source.notice) return source;
  const expansion = requested ?? COLLAPSED_REVIEW_FILE;
  const cached = expandedFiles.get(source);
  if (cached?.expansion === expansion) return cached.file;

  const contents =
    expansion.contents && reviewContentsMatchFile(source, expansion.contents)
      ? expansion.contents
      : null;
  const rows: ReviewRenderableRow[] = [];
  let previous: ReviewRenderableLineRow | undefined;

  const pushGap = (
    hunk: Omit<ReviewRenderableHunkRow, "hidden">,
    count: number | null,
    position: "first" | "middle" | "last",
  ) => {
    const start = positionsAfter(previous);
    const pushLines = (from: number, to: number) => {
      for (let offset = from; offset < to; offset += 1) {
        const newLineNumber = start.new + offset;
        const oldLineNumber = start.old + offset;
        rows.push({
          kind: "line",
          // The hunk id is scoped to the patch text, so a refreshed diff never reuses this one.
          id: `${hunk.id}:${newLineNumber}`,
          change: "context",
          oldLineNumber,
          newLineNumber,
          oldPosition: oldLineNumber,
          newPosition: newLineNumber,
          content: contents?.newLines[newLineNumber - 1] ?? "",
          additionTokenIndex: null,
          deletionTokenIndex: null,
          comparison: null,
        });
      }
    };
    const opened = contents ? expansion.gaps.get(start.new) : undefined;
    const fromStart = Math.min(opened?.fromStart ?? 0, count ?? 0);
    const fromEnd = Math.min(opened?.fromEnd ?? 0, (count ?? 0) - fromStart);
    const hiddenCount = count === null ? null : count - fromStart - fromEnd;
    pushLines(0, fromStart);
    if (hiddenCount !== 0) {
      rows.push({
        ...hunk,
        hidden: {
          gapStart: start.new,
          start: start.new + fromStart,
          count: hiddenCount,
          controls:
            hiddenCount !== null && hiddenCount <= REVIEW_EXPANSION_STEP
              ? "all"
              : position === "first"
                ? "up"
                : position === "last"
                  ? "down"
                  : "both",
          loading: expansion.loadingGap === start.new,
        },
      });
    }
    if (count !== null) pushLines(count - fromEnd, count);
  };

  source.rows.forEach((row, index) => {
    if (row.kind === "line") {
      rows.push(row);
      previous = row;
      return;
    }
    const next = source.rows[index + 1];
    const start = positionsAfter(previous);
    const count = next?.kind === "line" ? next.newPosition - start.new : -1;
    // A patch whose sides disagree about the gap cannot be filled in from the file.
    if (next?.kind !== "line" || count < 0 || next.oldPosition - start.old !== count) {
      rows.push(row);
      return;
    }
    pushGap(row, count, previous === undefined ? "first" : "middle");
  });

  if (source.changeType === "change" || source.changeType === "rename-changed") {
    const remaining = contents
      ? contents.newLines.length - (positionsAfter(previous).new - 1)
      : null;
    const mayContinue =
      !source.noEOFCRAdditions &&
      !source.noEOFCRDeletions &&
      source.rows
        .slice(-GIT_CONTEXT_LINES)
        .every((row) => row.kind === "line" && row.change === "context");
    if (remaining !== null || mayContinue) {
      pushGap(
        { kind: "hunk", id: `${source.rows[0]!.id}:end`, header: "", context: null },
        remaining,
        "last",
      );
    }
  }

  const file = { ...source, rows };
  expandedFiles.set(source, { expansion, file });
  return file;
}

/** The hunk row standing for the unchanged code an excerpt quotes, or null when none hides it. */
export function reviewRowHidingExcerpt(
  rows: ReadonlyArray<ReviewRenderableRow>,
  excerpt: string,
): ReviewRenderableHunkRow | null {
  const match = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@\n /.exec(excerpt);
  if (!match) return null;
  const quotedLine = Number(match[1]);
  for (const row of rows) {
    if (row.kind !== "hunk" || !row.hidden) continue;
    const { start, count } = row.hidden;
    if (quotedLine >= start && (count === null || quotedLine < start + count)) return row;
  }
  return null;
}
