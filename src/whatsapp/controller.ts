import type { Command, Photo } from "./handoff.ts";
import type { Reply } from "../queue/results.ts";

class ContactNotFound extends Error {}

const ui = {
  newChat: 'button[aria-label="New chat"]',
  drawer: '[data-testid="new-chat-drawer"]',
  search: '[data-testid="chat-list-search-container"] input',
  results: '[role="listitem"] [role="button"], [role="button"][data-testid="cell-frame-container"]',
  nestedResult: '[data-testid="message-yourself-row"], [data-testid="cell-frame-container"]',
  noResults: '[data-testid="no-results"]',
  header: '[data-testid="conversation-info-header-button"]',
  info: '[data-testid="chat-info-drawer"]',
  number: '[data-testid="contact-info-primary-title"], [data-testid="contact-info-secondary-title"]',
  blockNumber: '[data-testid="li-block"][role="button"][aria-label^="Block +"]',
  close: 'button[aria-label="Close"]',
  composer: '[data-testid="conversation-compose-box-input"]',
  chatTitle: '[data-testid="conversation-info-header-chat-title-name"]',
  selectedChat: '#pane-side [aria-selected="true"]',
  caption: '[data-testid="media-caption-input-container"][contenteditable="true"]',
  photoSend: '[aria-label="Send 1 selected"]',
  mediaSend: '[aria-label^="Send "][aria-label$=" selected"]',
  photoItem: '[data-testid="media-editor-attachment-thumb"]',
  photoPreview: 'img[alt="Preview"], img[aria-label="Preview"]',
  messageContainer: '[data-testid="msg-container"]',
  outgoing: '[aria-label="You:"], [data-testid="tail-out"]',
  imageMessage: '[data-testid="image-thumb"][aria-label="Open picture"]',
  imageCaption: '[data-testid~="image-caption"]',
  send: 'button[aria-label="Send"], button[data-testid="compose-btn-send"]',
  messages: '[data-testid^="conv-msg-"]',
  messageText: '[data-testid="selectable-text"], .selectable-text',
};

function visible(root: ParentNode, selector: string) {
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(
    el => el.getClientRects().length > 0 && el.getAttribute("aria-disabled") !== "true",
  );
}

function only(root: ParentNode, selector: string) {
  const matches = visible(root, selector);
  return matches.length === 1 ? matches[0] : undefined;
}

async function waitFor<T>(read: () => T | undefined, failure: string): Promise<T> {
  const deadline = performance.now() + 12_000;
  while (true) {
    const value = read();
    if (value !== undefined) return value;
    const remaining = deadline - performance.now();
    if (remaining <= 0) throw new Error(failure);
    await new Promise(resolve => setTimeout(resolve, Math.min(250, remaining)));
  }
}

function press(element: HTMLElement | undefined, failure: string) {
  if (!element || element.matches(":disabled")) throw new Error(failure);
  element.click();
}

function replaceSearch(input: HTMLInputElement, phone: string) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setValue) throw new Error("WhatsApp's search input changed.");
  input.focus();
  setValue.call(input, phone);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function openRecipient(phone: string) {
  const info = only(document, ui.info);
  if (info) press(only(info, ui.close), "Close contact info before starting a phone search.");
  if (!only(document, ui.drawer)) press(only(document, ui.newChat), "Open and sign in to WhatsApp Web.");
  const drawer = await waitFor(() => only(document, ui.drawer), "WhatsApp's New chat drawer did not open.");
  const input = await waitFor(() => {
    const field = only(drawer, ui.search);
    return field instanceof HTMLInputElement ? field : undefined;
  }, "WhatsApp's phone search was unavailable.");
  replaceSearch(input, phone);
  // Wait for the search results to update. A contact name is never used as identity.
  await new Promise(resolve => setTimeout(resolve, 750));
  const result = await waitFor(
    () => {
      if (input.value !== phone) return undefined;
      if (only(drawer, ui.noResults)) throw new ContactNotFound("WhatsApp found no match for this phone number.");
      return only(drawer, ui.results);
    },
    "Phone search did not produce one visible match.",
  ).catch((error: Error) => { throw new ContactNotFound(error.message); });

  // Some search wrappers require a click on the row inside them.
  press(only(result, ui.nestedResult) ?? result, "WhatsApp did not open the search result.");
  // The previous chat header can remain visible while WhatsApp opens the result.
  await waitFor(
    () => visible(document, ui.drawer).length === 0 ? true : undefined,
    "WhatsApp kept the New chat drawer open after the search result was selected.",
  );
  return waitFor(() => {
    const main = document.querySelector("#main");
    return main && only(main, ui.composer) ? only(main, ui.header) : undefined;
  }, "WhatsApp did not display a chat header and composer for the selected result.");
}

function phoneFromLabel(label: string) {
  const text = label.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  const matches = text.match(/\+[\d\s().-]+/g) ?? [];
  return matches.length === 1 ? matches[0].replace(/\D/g, "") : undefined;
}

async function verifyPhone(header: HTMLElement, phone: string) {
  press(header, "WhatsApp's contact info could not be opened.");
  const info = await waitFor(() => only(document, ui.info), "WhatsApp's contact info did not open.");
  try {
    const number = await waitFor(() => {
      const labels = [
        ...visible(info, ui.number).map(field => field.innerText),
        // Business info can name the account's number only on the Block control.
        ...visible(info, ui.blockNumber).map(control => control.getAttribute("aria-label") ?? ""),
      ];
      const numbers = new Set(labels.map(phoneFromLabel).filter(Boolean));
      return numbers.size === 1 ? [...numbers][0] : undefined;
    }, "WhatsApp did not display a verifiable phone number.");
    if (number !== phone.slice(1)) throw new Error("The open chat's phone number does not match.");
  } finally {
    press(only(info, ui.close), "Close contact info before continuing.");
  }
}

function composerText(composer: HTMLElement) {
  return composer.innerText.replace(/\r\n/g, "\n");
}

function pasteDraft(composer: HTMLElement, message: string) {
  const existing = composerText(composer);
  if (existing === message) return;
  if (existing.trim()) throw new Error("This chat already has a different draft. Review it in WhatsApp.");
  composer.focus();
  document.execCommand("insertText", false, message);
}

function messageIds(main: HTMLElement) {
  return new Set([...main.querySelectorAll(ui.messages)].map(node => node.getAttribute("data-testid")));
}

function mediaEditorOpen() {
  return visible(document, `${ui.caption}, ${ui.mediaSend}`).length > 0;
}

function pastePhoto(composer: HTMLElement, photo: Photo) {
  const decoded = atob(photo.base64);
  const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
  const files = new DataTransfer();
  files.items.add(new File([bytes], photo.name, { type: photo.mediaType }));
  composer.focus();
  composer.dispatchEvent(new ClipboardEvent("paste", { clipboardData: files, bubbles: true, cancelable: true }));
}

function findPhotoEditor(composer: HTMLElement, filename: string) {
  const caption = only(document, ui.caption);
  const send = only(document, ui.photoSend);
  if (!caption || !send || visible(document, ui.mediaSend).length !== 1 || send.matches(":disabled")) return;
  let editor = caption.parentElement;
  while (editor && !editor.contains(send)) editor = editor.parentElement;
  if (!editor || editor.contains(composer)) return;
  const item = only(editor, ui.photoItem);
  const image = only(editor, ui.photoPreview);
  if (item?.getAttribute("aria-label") !== `Open photo, ${filename}, item 1 of 1` ||
      !(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth) return;
  return { caption, send, item, image };
}

async function runPhoto(
  command: Extract<Command, { type: "xynes-photo" }>, main: HTMLElement,
  header: HTMLElement, composer: HTMLElement, clickSend: (button: HTMLElement) => void,
) {
  const title = only(main, ui.chatTitle);
  const label = title?.innerText.trim();
  if (!title || !label) throw new Error("Could not identify the verified chat while attaching a photo.");
  const selected = only(document, ui.selectedChat);
  const headerLabel = header.getAttribute("aria-label");
  const composerLabel = composer.getAttribute("aria-label");
  const abort = new AbortController();
  let interacted = false;
  const onInteraction = (event: Event) => { if (event.isTrusted) interacted = true; };
  for (const event of ["pointerdown", "keydown"]) {
    document.addEventListener(event, onInteraction, { capture: true, signal: abort.signal });
  }
  const assertSameChat = () => {
    if (interacted || only(document, ui.header) !== header || only(main, ui.chatTitle) !== title ||
        title.innerText.trim() !== label || header.getAttribute("aria-label") !== headerLabel ||
        !composer.isConnected || composer.getAttribute("aria-label") !== composerLabel ||
        (selected && only(document, ui.selectedChat) !== selected)) {
      throw new Error("The selected chat changed during photo preparation. Check the recipient again.");
    }
  };
  try {
    // Contact info cannot be opened over the media editor. Verify before staging and pin the chat.
    await verifyPhone(header, command.draft.phone);
    assertSameChat();
    if (mediaEditorOpen()) throw new Error("Close the open media preview in WhatsApp before checking another recipient.");
    // The quick-attach file input opens an editor without a caption.
    pastePhoto(composer, command.photo);
    const editor = await waitFor(() => {
      assertSameChat();
      return findPhotoEditor(composer, command.photo.name);
    }, "Could not verify a single loaded photo in WhatsApp. Nothing was sent.");
    const expected = command.draft.message.replace(/\r\n/g, "\n");
    const existing = composerText(editor.caption);
    if (existing.trim() && existing !== expected) {
      throw new Error("The photo editor already has a different caption. Review the WhatsApp draft before trying again.");
    }
    const imageSource = editor.image.currentSrc;
    pasteDraft(editor.caption, expected);
    const assertEditor = () => {
      assertSameChat();
      const current = findPhotoEditor(composer, command.photo.name);
      if (current?.send !== editor.send || current.caption !== editor.caption || current.item !== editor.item ||
          current.image !== editor.image || current.image.currentSrc !== imageSource) {
        throw new Error("The selected photo changed before sending.");
      }
    };
    await waitFor(() => {
      assertEditor();
      return composerText(editor.caption) === expected ? true : undefined;
    }, "The caption in WhatsApp does not exactly match the draft.");
    if (!command.send) return;

    assertEditor();
    if (composerText(editor.caption) !== expected) throw new Error("The caption changed before sending.");
    const previous = messageIds(main);
    clickSend(editor.send);
    await waitFor(() => {
      assertSameChat();
      if (mediaEditorOpen()) return undefined;
      const candidates = visible(main, ui.messages).flatMap(bubble => {
        const id = bubble.getAttribute("data-testid");
        if (!id || previous.has(id)) return [];
        const content = only(bubble, ui.messageContainer);
        if (!content?.querySelector(ui.outgoing) || !only(content, ui.imageMessage)) return [];
        const caption = only(content, ui.imageCaption);
        return caption ? [caption] : [];
      });
      return candidates.length === 1 && composerText(candidates[0]) === expected ? true : undefined;
    }, "Photo Send was clicked, but a matching outgoing photo could not be confirmed. Review the chat before retrying.");
  } finally {
    abort.abort();
  }
}

async function runCommand(command: Command): Promise<Reply> {
  let clickedSend = false;
  try {
    if (mediaEditorOpen()) {
      throw new Error("Close the open media preview in WhatsApp before checking another recipient.");
    }
    const phone = command.draft.phone;
    const header = await openRecipient(phone);
    const main = header.closest<HTMLElement>("#main");
    if (!main) throw new Error("WhatsApp's chat layout changed.");
    if (command.type === "xynes-photo") {
      const composer = await waitFor(() => only(main, ui.composer), "The WhatsApp composer did not open.");
      await runPhoto(command, main, header, composer, button => {
        clickedSend = true;
        button.click();
      });
      return { ok: true };
    }
    await verifyPhone(header, phone);
    const composer = await waitFor(() => only(main, ui.composer), "The WhatsApp composer did not open.");
    const expected = command.draft.message.replace(/\r\n/g, "\n");
    pasteDraft(composer, expected);
    await waitFor(
      () => composerText(composer) === expected ? true : undefined,
      "The draft in WhatsApp does not exactly match the requested message.",
    );
    if (!command.send) return { ok: true };

    await verifyPhone(header, phone);
    if (!header.isConnected || only(document, ui.header) !== header ||
        only(main, ui.composer) !== composer || composerText(composer) !== expected) {
      throw new Error("The selected chat or draft changed before sending.");
    }
    const previous = messageIds(main);
    const sendButton = only(main, ui.send);
    if (!sendButton || sendButton.matches(":disabled")) throw new Error("WhatsApp's Send button was unavailable.");

    clickedSend = true;
    sendButton.click();
    await waitFor(() => {
      if (!header.isConnected || composerText(composer).trim()) return undefined;
      const bubbles = [...main.querySelectorAll<HTMLElement>(ui.messages)];
      return bubbles.some(bubble => !previous.has(bubble.getAttribute("data-testid")) &&
        [...bubble.querySelectorAll<HTMLElement>(ui.messageText)]
          .some(text => text.innerText === expected)) ? true : undefined;
    }, "Send was clicked, but a matching message could not be confirmed. Review the chat before retrying.");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "WhatsApp action failed.",
      kind: clickedSend ? "uncertain" : error instanceof ContactNotFound ? "not-found" : "failed",
    };
  }
}

const binding = globalThis as typeof globalThis & { xynesWhatsAppController?: true };
if (!binding.xynesWhatsAppController) {
  binding.xynesWhatsAppController = true;
  let busy = false;
  chrome.runtime.onMessage.addListener((command: Command, sender, reply: (value: Reply) => void) => {
    if (sender.id !== chrome.runtime.id ||
        (command.type !== "xynes-draft" && command.type !== "xynes-photo")) return;
    if (busy) {
      reply({ ok: false, error: "A WhatsApp action is already in progress.", kind: "failed" });
      return;
    }
    busy = true;
    void runCommand(command).then(result => {
      busy = false;
      reply(result);
    });
    return true;
  });
}
