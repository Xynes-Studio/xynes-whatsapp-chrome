import { parseDrafts, type Draft } from "../whatsapp/handoff.ts";
import { runSequence } from "../whatsapp/sequence.ts";

const form = document.querySelector<HTMLFormElement>("#draft");
const phones = document.querySelector<HTMLTextAreaElement>("#phones");
const message = document.querySelector<HTMLTextAreaElement>("#message");
const preview = document.querySelector<HTMLButtonElement>("#preview");
const start = document.querySelector<HTMLButtonElement>("#start");
const stop = document.querySelector<HTMLButtonElement>("#stop");
const consent = document.querySelector<HTMLInputElement>("#consent");
const status = document.querySelector<HTMLElement>("#status");

if (!form || !phones || !message || !preview || !start || !stop || !consent || !status) {
  throw new Error("Missing WhatsApp queue controls.");
}

const tabArgument = new URL(location.href).searchParams.get("tab");
const tabId = tabArgument && /^\d+$/.test(tabArgument) ? Number(tabArgument) : undefined;
const queueKey = "lastRun";
type Receipt = { phone: string; message: string; state: "started" | "submitted" };
let stopped = false;
let waitTimer: ReturnType<typeof setTimeout> | undefined;
let wake: (() => void) | undefined;

async function runInWhatsApp(tab: number, draft: Draft, send: boolean) {
  const reply: { ok: true } | { ok: false; error: string; uncertain: boolean } =
    await chrome.tabs.sendMessage(tab, { type: "xynes-draft", draft, send });
  if (!reply.ok) throw new Error(reply.error);
}

const wait = (ms: number) => new Promise<void>(resolve => {
  wake = resolve;
  waitTimer = setTimeout(resolve, ms);
});

stop.addEventListener("click", () => {
  stopped = true;
  clearTimeout(waitTimer);
  wake?.();
  status.textContent = "Stopping after the current WhatsApp action.";
});

form.addEventListener("submit", event => {
  event.preventDefault();
  if (tabId === undefined || start.disabled) return;
  const send = event.submitter === start;

  let drafts: Draft[];
  try {
    drafts = parseDrafts(phones.value, message.value);
    if (send && !consent.checked) throw new Error("Confirm that all recipients opted in.");
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : "Review the recipients and draft.";
    return;
  }

  stopped = false;
  start.disabled = preview.disabled = phones.disabled = message.disabled = consent.disabled = true;
  stop.disabled = !send;
  status.textContent = "Connecting to the selected WhatsApp tab…";

  void navigator.locks.request("xynes-whatsapp-send", { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Another XYNES tab is already working in WhatsApp.");
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || new URL(tab.url).origin !== "https://web.whatsapp.com") {
      throw new Error("Open the toolbar extension from an active WhatsApp Web tab.");
    }
    await chrome.scripting.executeScript({ target: { tabId }, files: ["controller.js"] });
    if (!send) {
      await runInWhatsApp(tabId, drafts[0], false);
      await chrome.tabs.update(tabId, { active: true });
      status.textContent = "The first recipient and unsent draft were verified in WhatsApp.";
      return;
    }

    const stored = await chrome.storage.local.get(queueKey);
    const previous = (stored[queueKey] ?? []) as Receipt[];
    const sameMessage = previous[0]?.message === drafts[0].message;
    const receipts = new Map((sameMessage ? previous : []).map(record => [record.phone, record]));
    if ([...receipts.values()].some(record => record.state === "started")) {
      throw new Error("A prior attempt is unresolved. Review the chat before running this draft again.");
    }
    const pending = drafts.filter(draft => !receipts.has(draft.phone));
    let submitted = drafts.length - pending.length;
    await runSequence(pending, async draft => {
      status.textContent = `Checking recipient ${submitted + 1} of ${drafts.length}…`;
      receipts.set(draft.phone, { ...draft, state: "started" });
      await chrome.storage.local.set({ [queueKey]: [...receipts.values()] });
      const reply: { ok: true } | { ok: false; error: string; uncertain: boolean } =
        await chrome.tabs.sendMessage(tabId, { type: "xynes-draft", draft, send: true });
      if (!reply.ok) {
        if (!reply.uncertain) {
          receipts.delete(draft.phone);
          await chrome.storage.local.set({ [queueKey]: [...receipts.values()] });
        }
        throw new Error(reply.error);
      }
      receipts.set(draft.phone, { ...draft, state: "submitted" });
      await chrome.storage.local.set({ [queueKey]: [...receipts.values()] });
      submitted += 1;
      status.textContent = `Submitted ${submitted} of ${drafts.length}. Waiting 15 seconds before the next recipient.`;
    }, wait, () => stopped);
    status.textContent = stopped
      ? `Stopped after ${submitted} of ${drafts.length} submissions.`
      : `Submitted ${submitted} of ${drafts.length} in WhatsApp.`;
  }).catch(error => {
    const detail = error instanceof Error ? error.message : "WhatsApp action failed.";
    status.textContent = `Stopped. ${detail} Review WhatsApp before retrying.`;
  }).finally(() => {
    clearTimeout(waitTimer);
    wake = undefined;
    start.disabled = preview.disabled = phones.disabled = message.disabled = consent.disabled = false;
    stop.disabled = true;
  });
});

if (tabId === undefined) {
  start.disabled = preview.disabled = true;
  status.textContent = "Open WhatsApp Web, then click XYNES WhatsApp in Chrome’s toolbar from that tab.";
}
