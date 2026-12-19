import type { Draft } from "./handoff.ts";

export const SEND_GAP_MS = 15_000;

export async function runSequence<T extends Draft>(
  drafts: T[],
  submit: (draft: T, index: number) => Promise<void>,
  wait: (ms: number) => Promise<void>,
  stopped: () => boolean,
) {
  for (const [index, draft] of drafts.entries()) {
    if (stopped()) return;
    if (index > 0) await wait(SEND_GAP_MS);
    if (stopped()) return;
    await submit(draft, index);
  }
}
