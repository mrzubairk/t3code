import { foldSearchText } from "@t3tools/shared/path";

export type ReviewFileTreeRow<F> =
  | {
      readonly kind: "directory";
      readonly path: string;
      readonly name: string;
      readonly depth: number;
      readonly expanded: boolean;
    }
  | { readonly kind: "file"; readonly file: F; readonly name: string; readonly depth: number };

interface Directory<F> {
  readonly kind: "directory";
  readonly path: string;
  readonly name: string;
  readonly entries: Array<Directory<F> | { readonly kind: "file"; readonly file: F }>;
  readonly directories: Map<string, Directory<F>>;
}

function createDirectory<F>(path: string, name: string): Directory<F> {
  return { kind: "directory", path, name, entries: [], directories: new Map() };
}

/**
 * Rows of a folder tree over `files`, in the order the diff shows them, so reading down the tree
 * matches scrolling down the diff. Folders that only hold one folder share its row.
 */
export function reviewFileTreeRows<F extends { readonly path: string }>(
  files: ReadonlyArray<F>,
  collapsedDirectories: ReadonlySet<string>,
): ReadonlyArray<ReviewFileTreeRow<F>> {
  const root = createDirectory<F>("", "");
  for (const file of files) {
    let directory = root;
    for (const name of file.path.split("/").slice(0, -1)) {
      let child = directory.directories.get(name);
      if (!child) {
        child = createDirectory<F>(directory.path ? `${directory.path}/${name}` : name, name);
        directory.directories.set(name, child);
        directory.entries.push(child);
      }
      directory = child;
    }
    directory.entries.push({ kind: "file", file });
  }

  const rows: Array<ReviewFileTreeRow<F>> = [];
  const visit = (parent: Directory<F>, depth: number) => {
    for (const entry of parent.entries) {
      if (entry.kind === "file") {
        const { file } = entry;
        rows.push({
          kind: "file",
          file,
          name: file.path.slice(file.path.lastIndexOf("/") + 1),
          depth,
        });
        continue;
      }
      let directory = entry;
      let name = entry.name;
      for (;;) {
        const only = directory.entries.length === 1 ? directory.entries[0] : undefined;
        if (only?.kind !== "directory") break;
        directory = only;
        name += `/${only.name}`;
      }
      const expanded = !collapsedDirectories.has(directory.path);
      rows.push({ kind: "directory", path: directory.path, name, depth, expanded });
      if (expanded) visit(directory, depth + 1);
    }
  };
  visit(root, 0);
  return rows;
}

export function reviewFilesInTreeOrder<F extends { readonly path: string }>(
  files: ReadonlyArray<F>,
): ReadonlyArray<F> {
  return reviewFileTreeRows(files, new Set()).flatMap((row) =>
    row.kind === "file" ? [row.file] : [],
  );
}

/** Files whose path holds every word of `query`, so "api test" finds tests under an api folder. */
export function filterReviewFiles<F extends { readonly path: string }>(
  files: ReadonlyArray<F>,
  query: string,
): ReadonlyArray<F> {
  const words = foldSearchText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return files;
  return files.filter((file) => {
    const path = foldSearchText(file.path);
    return words.every((word) => path.includes(word));
  });
}
