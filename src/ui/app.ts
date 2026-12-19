import { createReport, createTemplate, prepareSheet, readContactSheet, type CampaignRow, type ReportRow } from "../campaign/sheet.ts";
import { receiptKey, resultFromReply, type Receipt, type Reply } from "../queue/results.ts";
import { parseDrafts, type Draft } from "../whatsapp/handoff.ts";
import { runSequence } from "../whatsapp/sequence.ts";

function control<T extends HTMLElement>(selector: string) {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing queue control ${selector}.`);
  return element;
}

const form = control<HTMLFormElement>("#draft");
const sheet = control<HTMLInputElement>("#sheet");
const template = control<HTMLButtonElement>("#download-template");
const clearSheet = control<HTMLButtonElement>("#clear-sheet");
const downloadReport = control<HTMLButtonElement>("#download-report");
const manual = control<HTMLElement>("#manual-recipients");
const importSummary = control<HTMLElement>("#import-summary");
const importPreview = control<HTMLElement>("#import-preview");
const phones = control<HTMLTextAreaElement>("#phones");
const message = control<HTMLTextAreaElement>("#message");
const preview = control<HTMLButtonElement>("#preview");
const start = control<HTMLButtonElement>("#start");
const stop = control<HTMLButtonElement>("#stop");
const consent = control<HTMLInputElement>("#consent");
const status = control<HTMLElement>("#status");
const results = control<HTMLElement>("#results");
const summary = control<HTMLElement>("#results-summary");
const table = control<HTMLTableSectionElement>("#results-body");

const tabArgument = new URL(location.href).searchParams.get("tab");
const tabId = tabArgument && /^\d+$/.test(tabArgument) ? Number(tabArgument) : undefined;
const queueKey = "lastRun";
const reportKey = "lastReport";
let sheetRows: string[][] | undefined;
let importError = "";
let loading = false;
let running = false;
let stopped = false;
let importVersion = 0;
let report: ReportRow[] = [];
let waitTimer: ReturnType<typeof setTimeout> | undefined;
let wake: (() => void) | undefined;

function displayError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function setControls() {
  const unavailable = running || loading || tabId === undefined || Boolean(importError);
  preview.disabled = start.disabled = unavailable;
  form.setAttribute("aria-busy", String(running || loading));
  start.textContent = loading ? "Reading sheet…" : running ? "Queue running…" : "Start sending";
  sheet.disabled = clearSheet.disabled = phones.disabled = message.disabled = consent.disabled = running;
  manual.hidden = Boolean(sheet.files?.length);
  if (!running) {
    if (importError) status.textContent = importError;
    else if (loading) status.textContent = "Wait for the contact sheet preview to appear.";
    else if (tabId === undefined) {
      status.textContent = "Open WhatsApp Web, then click XYNES WhatsApp in Chrome’s toolbar from that tab.";
    }
  }
}

function rowsForRun(): CampaignRow[] {
  if (sheetRows) return prepareSheet(sheetRows, message.value);
  return parseDrafts(phones.value, message.value).map((draft, index) => ({ ...draft, row: index + 1 }));
}

function updateImportPreview() {
  importPreview.replaceChildren();
  if (!sheetRows) return;
  try {
    const rows = prepareSheet(sheetRows, message.value);
    const eligible = rows.filter(row => !row.exclusion);
    importSummary.textContent = `${sheet.files?.[0]?.name ?? "Contact sheet"} · ${eligible.length} ready · ${rows.length - eligible.length} excluded`;
    for (const row of eligible.slice(0, 3)) {
      const item = document.createElement("li");
      item.textContent = `Row ${row.row} · …${row.phone.slice(-4)} · ${row.message}`;
      importPreview.append(item);
    }
  } catch (error) {
    importSummary.textContent = displayError(error, "Review the uploaded columns.");
  }
}

sheet.addEventListener("change", () => {
  const version = ++importVersion;
  const file = sheet.files?.[0];
  sheetRows = undefined;
  importError = "";
  status.textContent = "";
  importPreview.replaceChildren();
  loading = Boolean(file);
  importSummary.textContent = file ? "Reading contact sheet…" : "";
  setControls();
  if (!file) return;
  void readContactSheet(file).then(rows => {
    if (version !== importVersion) return;
    prepareSheet(rows, message.value);
    sheetRows = rows;
    updateImportPreview();
  }).catch(error => {
    if (version !== importVersion) return;
    importError = displayError(error, "Could not read the contact sheet.");
    importSummary.textContent = "Sheet import failed.";
  }).finally(() => {
    if (version !== importVersion) return;
    loading = false;
    status.textContent = "";
    setControls();
  });
});

clearSheet.addEventListener("click", () => {
  sheet.value = "";
  sheet.dispatchEvent(new Event("change"));
});
message.addEventListener("change", updateImportPreview);

function downloadWorkbook(button: HTMLButtonElement, filename: string, create: () => Promise<ArrayBuffer>) {
  button.addEventListener("click", () => {
    button.disabled = true;
    void create().then(bytes => {
      const blob = new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }).catch(error => {
      status.textContent = displayError(error, "Could not create the workbook.");
    }).finally(() => { button.disabled = false; });
  });
}
downloadWorkbook(template, "xynes-contacts-template.xlsx", createTemplate);
downloadWorkbook(downloadReport, "xynes-whatsapp-report.xlsx", () => createReport(report));

function showReport(rows: ReportRow[]) {
  report = rows;
  if (!rows.length) return;
  results.hidden = false;
  const counts = new Map<string, number>();
  const entries = document.createDocumentFragment();
  for (const item of rows) {
    counts.set(item.outcome, (counts.get(item.outcome) ?? 0) + 1);
    const row = document.createElement("tr");
    for (const value of [String(item.row), item.phone ? `…${item.phone.slice(-4)}` : "—", item.outcome, item.detail]) {
      row.insertCell().textContent = value;
    }
    entries.append(row);
  }
  table.replaceChildren(entries);
  summary.textContent = [...counts].map(([outcome, count]) => `${count} ${outcome.toLowerCase()}`).join(" · ");
}

async function attachToWhatsApp(tab: number) {
  const selected = await chrome.tabs.get(tab);
  if (!selected.url || new URL(selected.url).origin !== "https://web.whatsapp.com") {
    throw new Error("Open the extension from an active WhatsApp Web tab.");
  }
  await chrome.scripting.executeScript({ target: { tabId: tab }, files: ["controller.js"] });
}

async function replyFromWhatsApp(tab: number, draft: Draft, send: boolean): Promise<Reply> {
  // A disconnected response cannot tell us whether a click reached WhatsApp.
  try {
    return await chrome.tabs.sendMessage(tab, { type: "xynes-draft", draft, send });
  } catch {
    return { ok: false, kind: "uncertain", error: "Lost the WhatsApp response. Check the chat before trying again." };
  }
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

async function sendCampaign(tab: number, rows: CampaignRow[]) {
  const stored = await chrome.storage.local.get(queueKey);
  const receipts = new Map(((stored[queueKey] ?? []) as Receipt[]).map(item => [receiptKey(item), item]));
  const results = rows.map<ReportRow>(row => {
    const prior = receipts.get(receiptKey(row));
    const base = { row: row.row, phone: row.phone };
    if (row.exclusion) return { ...base, outcome: "Excluded", detail: row.exclusion };
    if (prior?.state === "submitted") return { ...base, outcome: "Already submitted", detail: "This exact draft was previously submitted to this phone." };
    if (prior) return { ...base, outcome: "Uncertain", detail: "A prior attempt was unconfirmed. Review the chat before any resend." };
    return { ...base, outcome: "Queued", detail: "" };
  });
  const byRow = new Map(results.map(item => [item.row, item]));
  const pending = rows.filter(row => byRow.get(row.row)?.outcome === "Queued");

  const save = async () => {
    showReport(results);
    await chrome.storage.local.set({ [reportKey]: results });
  };
  await save();

  try {
    await runSequence(pending, async (row, index) => {
      const current = byRow.get(row.row)!;
      status.textContent = `Checking recipient ${index + 1} of ${pending.length}…`;
      try {
        // Reattach after a WhatsApp reload without retrying the previous row.
        await attachToWhatsApp(tab);
      } catch {
        Object.assign(current, { outcome: "Failed", detail: "Could not connect to the selected WhatsApp Web tab." });
        await save();
        return;
      }
      const key = receiptKey(row);
      const receipt: Receipt = { phone: row.phone, message: row.message, state: "started" };
      receipts.set(key, receipt);
      Object.assign(current, { outcome: "Uncertain", detail: "A submission is in progress or was interrupted." });
      await chrome.storage.local.set({ [queueKey]: [...receipts.values()], [reportKey]: results });
      const reply = await replyFromWhatsApp(tab, row, true);
      Object.assign(current, resultFromReply(reply));
      if (reply.ok) receipt.state = "submitted";
      else if (reply.kind === "uncertain") receipt.state = "uncertain";
      else receipts.delete(key);
      await chrome.storage.local.set({ [queueKey]: [...receipts.values()], [reportKey]: results });
      showReport(results);
      status.textContent = `Processed ${index + 1} of ${pending.length} queued recipients.`;
    }, wait, () => stopped);
  } finally {
    for (const item of results) {
      if (item.outcome === "Queued") {
        item.outcome = "Not attempted";
        item.detail = "The queue stopped before reaching this row.";
      }
    }
    await save();
  }
  status.textContent = stopped ? "Queue stopped. See the results below." : "Queue complete. See the results below.";
}

form.addEventListener("submit", event => {
  event.preventDefault();
  if (tabId === undefined || start.disabled) return;
  const send = event.submitter === start;
  let rows: CampaignRow[];
  try {
    rows = rowsForRun();
    if (!rows.length) throw new Error("The contact sheet contains no data rows.");
    if (send && !consent.checked && rows.some(row => !row.exclusion)) {
      throw new Error("Confirm that the recipients opted in.");
    }
  } catch (error) {
    status.textContent = displayError(error, "Review the recipients and draft.");
    return;
  }

  stopped = false;
  running = true;
  setControls();
  stop.disabled = !send;
  status.textContent = "Connecting to the selected WhatsApp tab…";

  void navigator.locks.request("xynes-whatsapp-send", { ifAvailable: true }, async lock => {
    if (!lock) throw new Error("Another XYNES tab is already working in WhatsApp.");
    if (send) {
      await sendCampaign(tabId, rows);
      return;
    }
    const first = rows.find(row => !row.exclusion);
    if (!first) throw new Error("No eligible recipient is available to preview.");
    await attachToWhatsApp(tabId);
    const reply = await replyFromWhatsApp(tabId, first, false);
    if (!reply.ok) throw new Error(reply.error);
    await chrome.tabs.update(tabId, { active: true });
    status.textContent = "The first recipient and unsent draft were verified in WhatsApp.";
  }).catch(error => {
    status.textContent = `Stopped. ${displayError(error, "The queue encountered an error.")}`;
  }).finally(() => {
    clearTimeout(waitTimer);
    wake = undefined;
    running = false;
    stop.disabled = true;
    setControls();
  });
});

setControls();
void chrome.storage.local.get(reportKey).then(stored => {
  if (!running && !report.length && Array.isArray(stored[reportKey])) showReport(stored[reportKey] as ReportRow[]);
}).catch(() => {
  // The current run can still proceed and show a report if old results cannot be read.
});
