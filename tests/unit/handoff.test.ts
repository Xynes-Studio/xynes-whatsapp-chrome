import assert from "node:assert/strict";
import test from "node:test";
import { parseDrafts } from "../../src/whatsapp/handoff.ts";
import { runSequence, SEND_GAP_MS } from "../../src/whatsapp/sequence.ts";

test("normalizes recipients and preserves the exact draft", () => {
  const message = "Hi Asha 👋\nJoin us at 4:00? RSVP +1 & bring a friend.";
  assert.deepEqual(parseDrafts(" +1 (202) 555-0101 \n+1 202 555 0102 ", message), [
    { phone: "+12025550101", message },
    { phone: "+12025550102", message },
  ]);
});

test("rejects bad phone input, duplicates and blank drafts", () => {
  assert.throws(() => parseDrafts("2025550101", "Hi"), /international/);
  assert.throws(() => parseDrafts("+12025550101 ext. 22", "Hi"), /international/);
  assert.throws(() => parseDrafts("+12025550101\n+1 202 555 0101", "Hi"), /duplicate/);
  assert.throws(() => parseDrafts("+12025550101", " \n"), /message draft/);
});

test("waits 15 seconds after a completed submission and stops on a rejection", async () => {
  const drafts = parseDrafts("+12025550101\n+12025550102\n+12025550103", "Hi");
  const timeline: (string | number)[] = [];

  await assert.rejects(runSequence(drafts, async draft => {
    timeline.push(draft.phone);
    if (draft.phone === drafts[1].phone) throw new Error("recipient mismatch");
  }, async ms => { timeline.push(ms); }, () => false), /recipient mismatch/);
  assert.deepEqual(timeline, ["+12025550101", 15_000, "+12025550102"]);
  assert.equal(SEND_GAP_MS, 15_000);
});

test("stop during the gap prevents opening the next recipient", async () => {
  const drafts = parseDrafts("+12025550101\n+12025550102", "Hi");
  let stopped = false;
  const sent: string[] = [];
  await runSequence(drafts, async draft => { sent.push(draft.phone); },
    async () => { stopped = true; }, () => stopped);
  assert.deepEqual(sent, ["+12025550101"]);
});
