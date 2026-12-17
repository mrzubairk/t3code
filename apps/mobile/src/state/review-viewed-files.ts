import { createRuntimeCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { AsyncResult, Atom } from "effect/reactivity";

import * as Runtime from "../lib/runtime";
import * as MobileDatabase from "../persistence/mobile-database";

const CACHE_KIND = "review-viewed";
const CACHE_SCHEMA_VERSION = 1;

/** The revision each file had when it was marked viewed; null once the mark is taken off. */
export type ReviewViewedRevisions = Readonly<Record<string, string | null>>;

const ViewedBySection = Schema.Record(
  Schema.String,
  Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
);
type ViewedBySection = typeof ViewedBySection.Type;
const decodeViewed = Schema.decodeUnknownEffect(Schema.fromJsonString(ViewedBySection));
const encodeViewed = Schema.encodeEffect(Schema.fromJsonString(ViewedBySection));

interface ViewedThread {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

const NO_VIEWED_FILES: ViewedBySection = Object.freeze({});
const NO_VIEWED_FILES_ATOM = Atom.make(NO_VIEWED_FILES).pipe(Atom.keepAlive);

const viewedRuntime = Atom.runtime(Runtime.layer);
const writes = Semaphore.makeUnsafe(1);

const loadViewed = Effect.fn("ReviewViewedFiles.load")(
  function* (thread: ViewedThread) {
    const database = yield* MobileDatabase.MobileDatabase;
    const payload = yield* database.loadCache(thread.environmentId, CACHE_KIND, thread.threadId);
    return Option.isNone(payload) ? NO_VIEWED_FILES : yield* decodeViewed(payload.value);
  },
  Effect.catch((error) =>
    Effect.logWarning("Could not load viewed review files.", error).pipe(
      Effect.as(NO_VIEWED_FILES),
    ),
  ),
);

const threadKey = (thread: ViewedThread) => JSON.stringify([thread.environmentId, thread.threadId]);

const storedFamily = Atom.family((key: string) => {
  const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
  return viewedRuntime.atom(loadViewed({ environmentId, threadId })).pipe(Atom.keepAlive);
});

// Marks made in this session. Kept apart from the stored ones, which may land after them.
const editedFamily = Atom.family((_key: string) => Atom.make(NO_VIEWED_FILES).pipe(Atom.keepAlive));

const viewedFamily = Atom.family((key: string) =>
  Atom.make((get): ViewedBySection => {
    const stored = AsyncResult.getOrElse(get(storedFamily(key)), () => NO_VIEWED_FILES);
    const edited = get(editedFamily(key));
    const merged: Record<string, ReviewViewedRevisions> = { ...stored };
    for (const [sectionId, revisions] of Object.entries(edited)) {
      merged[sectionId] = { ...stored[sectionId], ...revisions };
    }
    return merged;
  }).pipe(Atom.withLabel(`mobile:review:viewed-files:${key}`)),
);

export function reviewViewedFilesAtom(thread: ViewedThread | null) {
  return thread === null ? NO_VIEWED_FILES_ATOM : viewedFamily(threadKey(thread));
}

export const setReviewFileViewed = createRuntimeCommand(viewedRuntime, {
  label: "mobile:review:set-file-viewed",
  execute: Effect.fn("ReviewViewedFiles.set")(function* (
    input: ViewedThread & {
      readonly sectionId: string;
      readonly fileKey: string;
      readonly revision: string | null;
    },
    registry,
  ) {
    const withMark = (current: ViewedBySection): ViewedBySection => ({
      ...current,
      [input.sectionId]: { ...current[input.sectionId], [input.fileKey]: input.revision },
    });
    yield* Effect.sync(() => registry.update(editedFamily(threadKey(input)), withMark));
    const database = yield* MobileDatabase.MobileDatabase;
    yield* loadViewed(input).pipe(
      Effect.map(withMark),
      Effect.flatMap(encodeViewed),
      Effect.flatMap((payload) =>
        database.saveCache(
          input.environmentId,
          CACHE_KIND,
          input.threadId,
          CACHE_SCHEMA_VERSION,
          payload,
        ),
      ),
      writes.withPermit,
    );
  }),
});
