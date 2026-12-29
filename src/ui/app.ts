import { createReport, createTemplate, prepareSheet, readContactSheet, type CampaignRow, type ReportRow } from "../campaign/sheet.ts";
import { receiptKey, resultFromReply, type Receipt, type Reply } from "../queue/results.ts";
import { parseDrafts, type Command, type Photo } from "../whatsapp/handoff.ts";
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
const photo = control<HTMLInputElement>("#photo");
const photoStatus = control<HTMLElement>("#photo-status");
const photoError = control<HTMLElement>("#photo-error");
const photoPreview = control<HTMLImageElement>("#photo-preview");
const removePhoto = control<HTMLButtonElement>("#remove-photo");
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
let photoVersion = 0;
let photoLoading = false;
let photoUrl: string | undefined;
let report: ReportRow[] = [];
let waitTimer: ReturnType<typeof setTimeout> | undefined;
let wake: (() => void) | undefined;

function displayError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function setControls() {
  const unavailable = running || loading || tabId === undefined || Boolean(importError);
  const selectedPhoto = photo.files?.[0];
  preview.disabled = start.disabled = unavailable || Boolean(selectedPhoto && (photoLoading || !photoUrl));
  form.setAttribute("aria-busy", String(running || loading || photoLoading));
  start.textContent = loading ? "Reading sheet…" : running ? "Queue running…" : "Start sending";
  sheet.disabled = clearSheet.disabled = phones.disabled = message.disabled = consent.disabled = running;
  photo.disabled = removePhoto.disabled = running;
  removePhoto.hidden = !selectedPhoto;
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

function clearPhotoPreview() {
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = undefined;
  photoPreview.hidden = true;
  photoPreview.removeAttribute("src");
}

async function decodePhoto(file: File) {
  if (file.size > 5 * 1024 * 1024) throw new Error("Choose a photo no larger than 5 MiB.");
  const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const jpeg = [0xff, 0xd8, 0xff];
  const isPng = /\.png$/i.test(file.name) && png.every((byte, index) => bytes[index] === byte);
  const isJpeg = /\.jpe?g$/i.test(file.name) && jpeg.every((byte, index) => bytes[index] === byte);
  if (!isPng && !isJpeg) throw new Error("Choose a JPEG or PNG photo.");
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return url;
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("This photo could not be opened.");
  }
}

photo.addEventListener("change", () => {
  const version = ++photoVersion;
  const file = photo.files?.[0];
  clearPhotoPreview();
  if (!running && !importError && !loading) status.textContent = "";
  photoError.textContent = "";
  photoError.hidden = true;
  photo.removeAttribute("aria-invalid");
  photoLoading = Boolean(file);
  photoStatus.textContent = file ? "Checking photo…" : "";
  setControls();
  if (!file) return;
  void decodePhoto(file).then(url => {
    if (version !== photoVersion) {
      URL.revokeObjectURL(url);
      return;
    }
    photoUrl = photoPreview.src = url;
    photoPreview.hidden = false;
    photoStatus.textContent = `${file.name} · ${Math.ceil(file.size / 1024).toLocaleString()} KiB`;
  }).catch(error => {
    if (version !== photoVersion) return;
    photoStatus.textContent = "";
    photoError.textContent = displayError(error, "Could not read this photo.");
    photoError.hidden = false;
    photo.setAttribute("aria-invalid", "true");
  }).finally(() => {
    if (version !== photoVersion) return;
    photoLoading = false;
    setControls();
  });
});

removePhoto.addEventListener("click", () => {
  photo.value = "";
  photo.dispatchEvent(new Event("change"));
  photo.focus();
});

async function preparePhoto(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const photoHash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16_384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16_384));
  }
  const attachment: Photo = {
    name: file.name, mediaType: /\.png$/i.test(file.name) ? "image/png" : "image/jpeg", base64: btoa(binary),
  };
  return { attachment, photoHash };
}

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

async function replyFromWhatsApp(tab: number, command: Command): Promise<Reply> {
  // A disconnected response cannot tell us whether a click reached WhatsApp.
  try {
    return await chrome.tabs.sendMessage(tab, command);
  } catch {
    if (!command.send) {
      return { ok: false, kind: "failed", error: "Could not finish the preview. Check WhatsApp Web, then reopen the extension from that tab." };
    }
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

async function sendCampaign(tab: number, rows: CampaignRow[], photo?: Awaited<ReturnType<typeof preparePhoto>>) {
  const stored = await chrome.storage.local.get(queueKey);
  const receipts = new Map(((stored[queueKey] ?? []) as Receipt[]).map(item => [receiptKey(item), item]));
  const results = rows.map<ReportRow>(row => {
    const prior = receipts.get(receiptKey({ ...row, photoHash: photo?.photoHash }));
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
      const receipt: Receipt = {
        phone: row.phone, message: row.message, state: "started", ...(photo && { photoHash: photo.photoHash }),
      };
      const key = receiptKey(receipt);
      receipts.set(key, receipt);
      Object.assign(current, { outcome: "Uncertain", detail: "A submission is in progress or was interrupted." });
      await chrome.storage.local.set({ [queueKey]: [...receipts.values()], [reportKey]: results });
      const reply = await replyFromWhatsApp(tab, photo
        ? { type: "xynes-photo", draft: row, photo: photo.attachment, send: true }
        : { type: "xynes-draft", draft: row, send: true });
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
  const send = event.submitter === start;
  const selectedPhoto = photo.files?.[0];
  if (tabId === undefined || (send ? start.disabled : preview.disabled)) return;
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
    const preparedPhoto = selectedPhoto && await preparePhoto(selectedPhoto);
    if (send) {
      await sendCampaign(tabId, rows, preparedPhoto);
      return;
    }
    const first = rows.find(row => !row.exclusion);
    if (!first) throw new Error("No eligible recipient is available to preview.");
    await attachToWhatsApp(tabId);
    const reply = await replyFromWhatsApp(tabId, preparedPhoto
      ? { type: "xynes-photo", draft: first, photo: preparedPhoto.attachment, send: false }
      : { type: "xynes-draft", draft: first, send: false });
    if (!reply.ok) throw new Error(reply.error);
    await chrome.tabs.update(tabId, { active: true });
    status.textContent = preparedPhoto
      ? "The recipient, photo and caption were verified in WhatsApp. Nothing was sent. Close the photo preview before starting the queue."
      : "The first recipient and unsent draft were verified in WhatsApp.";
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
