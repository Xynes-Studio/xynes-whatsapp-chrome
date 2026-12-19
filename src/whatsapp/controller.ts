import type { Draft } from "./handoff.ts";
import type { Reply } from "../queue/results.ts";

type Command = { type: "xynes-draft"; draft: Draft; send: boolean };
class ContactNotFound extends Error {}

const ui = {
  newChat: 'button[aria-label="New chat"]',
  drawer: '[data-testid="new-chat-drawer"]',
  search: '[data-testid="chat-list-search-container"] input',
  results: '[role="listitem"] [role="button"]',
  noResults: '[data-testid="no-results"]',
  header: '[data-testid="conversation-info-header-button"]',
  headerContainer: '[data-testid="conversation-info-header"]',
  chatTitle: '[data-testid="conversation-info-header-chat-title-name"]',
  info: '[data-testid="chat-info-drawer"]',
  number: '[data-testid="contact-info-primary-title"], [data-testid="contact-info-secondary-title"]',
  close: 'button[aria-label="Close"]',
  composer: '[data-testid="conversation-compose-box-input"]',
  send: 'button[aria-label="Send"], button[data-testid="compose-btn-send"]',
  messages: '[data-testid^="conv-msg-"]',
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
  for (let i = 0; i < 48; i++) {
    const value = read();
    if (value !== undefined) return value;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(failure);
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
  const expectedTitle = result.querySelector('[data-testid="cell-frame-title"]')?.textContent?.trim();
  if (!expectedTitle) throw new Error("WhatsApp's search result had no readable contact name.");
  press(result, "WhatsApp did not open the search result.");
  const header = await waitFor(() => {
    const candidate = only(document, ui.header);
    const title = candidate?.closest(ui.headerContainer)?.querySelector(ui.chatTitle);
    return title?.textContent?.trim() === expectedTitle ? candidate : undefined;
  }, "The selected chat did not match the search result.");
  return header;
}

function phoneFromContactInfo(field: HTMLElement) {
  const text = field.innerText.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  const matches = text.match(/\+[\d\s().-]+/g) ?? [];
  return matches.length === 1 ? matches[0].replace(/\D/g, "") : undefined;
}

async function verifyPhone(header: HTMLElement, phone: string) {
  press(header, "WhatsApp's contact info could not be opened.");
  const info = await waitFor(() => only(document, ui.info), "WhatsApp's contact info did not open.");
  try {
    const number = await waitFor(() => {
      const numbers = new Set(visible(info, ui.number).map(phoneFromContactInfo).filter(Boolean));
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

async function runCommand({ draft, send }: Command): Promise<Reply> {
  let clickedSend = false;
  try {
    const header = await openRecipient(draft.phone);
    const main = header.closest<HTMLElement>("#main");
    if (!main) throw new Error("WhatsApp's chat layout changed.");
    await verifyPhone(header, draft.phone);
    const composer = await waitFor(() => only(main, ui.composer), "The WhatsApp composer did not open.");
    const expected = draft.message.replace(/\r\n/g, "\n");
    pasteDraft(composer, expected);
    await waitFor(
      () => composerText(composer) === expected ? true : undefined,
      "The draft in WhatsApp does not exactly match the requested message.",
    );
    if (!send) return { ok: true };

    await verifyPhone(header, draft.phone);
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
        [...bubble.querySelectorAll<HTMLElement>('[data-testid="selectable-text"], .selectable-text')]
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
    if (sender.id !== chrome.runtime.id || command.type !== "xynes-draft") return;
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
