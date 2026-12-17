import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vite-plus/test";

import { buildReviewParsedDiff, type ReviewRenderableFile } from "./reviewModel";
import { useReviewFileVisibility } from "./reviewFileVisibility";

function patch(path: string, line: string) {
  const objectId = Buffer.from(line).toString("hex");
  return `diff --git a/${path} b/${path}\nindex 1111111..${objectId} 100644\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-old\n+${line}\n`;
}

function files(diff: string): ReadonlyArray<ReviewRenderableFile> {
  const parsed = buildReviewParsedDiff(diff, "turn:3");
  if (parsed.kind !== "files") throw new Error("Expected structured diff");
  return parsed.files;
}

function reader() {
  let expansion: Record<string, boolean | undefined> = {};
  let viewedRevisions: Record<string, string | null> = {};
  return (current: ReadonlyArray<ReviewRenderableFile>) => {
    let result: ReturnType<typeof useReviewFileVisibility> | undefined;
    function Probe({ report }: { report: (value: typeof result) => void }) {
      report(
        useReviewFileVisibility({
          files: current,
          expansion,
          viewedRevisions,
          onExpansionChange: (key, expanded) => {
            expansion = { ...expansion, [key]: expanded };
          },
          onViewedChange: (key, revision) => {
            viewedRevisions = { ...viewedRevisions, [key]: revision };
          },
        }),
      );
      return null;
    }
    renderToStaticMarkup(<Probe report={(value) => (result = value)} />);
    const paths = (ids: ReadonlyArray<string>) =>
      ids.map((id) => current.find((file) => file.id === id)!.path);
    return {
      collapsed: paths(result!.collapsedFileIds),
      viewed: paths(result!.viewedFileIds),
      toggleExpanded: (path: string) =>
        result!.toggleExpandedFile(current.find((file) => file.path === path)!.id),
      toggleViewed: (path: string) =>
        result!.toggleViewedFile(current.find((file) => file.path === path)!.id),
    };
  };
}

it("keeps files the reader left open expanded when the section's diff changes", () => {
  const read = reader();
  const before = files(patch("a.ts", "one") + patch("b.ts", "two"));
  read(before).toggleExpanded("a.ts");
  expect(read(before).collapsed).toEqual(["a.ts"]);

  const after = files(patch("a.ts", "changed") + patch("b.ts", "two"));
  expect(read(after).collapsed).not.toContain("b.ts");
});

it("keeps a file viewed and folded until that file changes", () => {
  const read = reader();
  const before = files(patch("a.ts", "one") + patch("b.ts", "two"));
  read(before).toggleViewed("a.ts");
  read(before).toggleViewed("b.ts");
  expect(read(before)).toMatchObject({ viewed: ["a.ts", "b.ts"], collapsed: ["a.ts", "b.ts"] });

  const after = files(patch("a.ts", "changed") + patch("b.ts", "two"));
  expect(read(after)).toMatchObject({ viewed: ["b.ts"], collapsed: ["b.ts"] });
});
