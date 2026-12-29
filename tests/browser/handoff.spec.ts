import { cp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, expect, test, type TestInfo } from "@playwright/test";
import ExcelJS from "exceljs";

async function openFixture(testInfo: TestInfo) {
  const extension = testInfo.outputPath("extension");
  await cp(resolve("dist"), extension, { recursive: true });
  const manifestFile = join(extension, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  // Stand in for the temporary grant from the operator's toolbar click.
  manifest.host_permissions = ["https://web.whatsapp.com/*"];
  await writeFile(manifestFile, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(testInfo.outputPath("profile"), {
    channel: "chromium",
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });

  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  await context.route(/^https?:\/\//, async route => {
    if (new URL(route.request().url()).origin === "https://web.whatsapp.com") {
      await route.fulfill({ contentType: "text/html", path: resolve("tests/fixtures/whatsapp.html") });
    } else {
      await route.abort();
    }
  });
  const chat = await context.newPage();
  await chat.goto("https://web.whatsapp.com/");
  const tabId = await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: "https://web.whatsapp.com/*" });
    return tabs[0]?.id;
  });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/index.html?tab=${tabId}`);
  return { context, chat, page };
}

test("preview and sending open the nested self-chat result and verify delayed chat switches", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  test.setTimeout(60_000);
  const { context, chat, page } = await openFixture(testInfo);
  try {
    const phones = page.getByLabel("Recipient phone numbers");
    const message = page.getByLabel("Default message", { exact: true });
    const status = page.locator("#status");
    const draft = "Hi Asha 👋\nAre you joining us? Bring +1 & RSVP.";
    await phones.fill("+12025550101\n+12025550102");
    await message.fill(draft);
    await page.getByRole("button", { name: "Check first draft" }).click();
    await expect(status).toContainText("unsent draft were verified", { timeout: 15_000 });
    await expect(chat.getByTestId("new-chat-drawer")).toBeHidden();
    await expect(chat.getByTestId("conversation-info-header-chat-title-name")).toHaveText("Test contact (You)");
    await expect.poll(() => chat.getByRole("textbox", { name: "Composer" }).innerText()).toBe(draft);
    await expect(chat.locator("#actions")).toBeEmpty();

    await page.getByLabel("Everyone on this list opted in to these messages.").check();
    await page.getByRole("button", { name: "Start sending" }).click();
    await expect(status).toContainText("Queue complete", { timeout: 24_000 });
    await expect(page.locator("#results-summary")).toHaveText("2 submitted");
    await page.getByRole("button", { name: "Start sending" }).click();
    await expect(page.locator("#results-summary")).toHaveText("2 already submitted");

    const actions: { phone: string; text: string; at: number }[] =
      JSON.parse((await chat.locator("#actions").textContent()) ?? "[]");
    expect(actions.map(({ phone, text }) => ({ phone, text }))).toEqual([
      { phone: "+12025550101", text: draft },
      { phone: "+12025550102", text: draft },
    ]);
    expect(actions[1].at - actions[0].at).toBeGreaterThanOrEqual(15_000);
  } finally {
    await context.close();
  }
});

for (const [kind, phone, title] of [
  ["saved non-self", "+12025550102", "Test contact"],
  ["unsaved business", "+12025550107", "Test business"],
]) {
  test(`previews the ${kind} contact without sending`, async ({ browserName }, testInfo) => {
    test.skip(browserName !== "chromium", "Extensions require Chromium.");
    const { context, chat, page } = await openFixture(testInfo);
    try {
      const draft = `A test draft for a ${kind} contact.`;
      await page.getByLabel("Recipient phone numbers").fill(phone);
      await page.getByLabel("Default message", { exact: true }).fill(draft);
      await page.getByRole("button", { name: "Check first draft" }).click();
      await expect(page.locator("#status")).toContainText("unsent draft were verified", { timeout: 15_000 });
      await expect(chat.getByTestId("new-chat-drawer")).toBeHidden();
      await expect(chat.getByTestId("conversation-info-header-chat-title-name")).toHaveText(title);
      await expect(chat.getByRole("textbox", { name: "Composer" })).toHaveText(draft);
      await expect(chat.locator("#actions")).toBeEmpty();
    } finally {
      await context.close();
    }
  });
}

const photoBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64");
const campaignPhoto = { name: "event.png", mimeType: "image/png", buffer: photoBytes };

test("stages a photo and exact caption only in the verified chat without sending", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  const { context, chat, page } = await openFixture(testInfo);
  try {
    const caption = "Event photo\nSee you there!";
    const photo = page.getByLabel("Campaign photo");
    const preview = page.getByRole("button", { name: "Check first draft" });
    const status = page.locator("#status");
    const editor = chat.getByRole("dialog", { name: "Photo preview" });
    await expect(photo).toBeVisible();
    await page.getByLabel("Contact sheet").setInputFiles({
      name: "invites.csv", mimeType: "text/csv",
      buffer: Buffer.from("phone,whatsapp_opt_in,consent_source,full_name,message\n" +
        "+12025550103,yes,Synthetic,Test Contact,\"Event photo\nSee you there!\""),
    });
    await photo.setInputFiles(campaignPhoto);
    await expect(page.getByRole("img", { name: "Selected photo preview" })).toBeVisible();
    await expect(page.getByText("event.png", { exact: false })).toBeVisible();
    await preview.click();
    await expect(status).toContainText("phone number does not match");
    await expect(editor).toBeHidden();

    await page.getByLabel("Contact sheet").setInputFiles({
      name: "invites.csv", mimeType: "text/csv",
      buffer: Buffer.from("phone,whatsapp_opt_in,consent_source,full_name,message\n" +
        "+12025550107,yes,Synthetic,Test Contact,\"Event photo\nSee you there!\""),
    });
    const composer = chat.getByRole("textbox", { name: "Composer" });
    await composer.fill("Existing text draft");
    await chat.evaluate(() => {
      const editor = document.createElement("button");
      editor.id = "pending-photo";
      editor.setAttribute("aria-label", "Send 1 selected");
      editor.textContent = "Send 1 selected";
      document.body.append(editor);
    });
    await preview.click();
    await expect(status).toContainText("Close the open media preview");
    await expect(editor).toBeHidden();
    await chat.locator("#pending-photo").evaluate(editor => editor.remove());

    await preview.click();
    await expect(status).toContainText("already has a different caption");
    await expect(composer).toHaveText("Existing text draft");
    await editor.getByRole("button", { name: "Close photo preview" }).click();
    await composer.fill("");

    await preview.click();
    await expect(status).toContainText("photo and caption were verified", { timeout: 15_000 });
    await expect(editor.getByRole("tab", { name: "Open photo, event.png, item 1 of 1" })).toBeVisible();
    await expect.poll(() => editor.getByRole("textbox", { name: "Add a caption" }).innerText()).toBe(caption);
    await expect(chat.getByTestId("conversation-info-header-chat-title-name")).toHaveText("Test business");
    await expect(composer).toBeEmpty();
    await expect(chat.locator("#actions")).toBeEmpty();
    await expect(chat.locator("#photo-actions")).toBeEmpty();
  } finally {
    await context.close();
  }
});

test("queues photos with exact captions, paces sends and deduplicates by photo content", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  test.setTimeout(65_000);
  const { context, chat, page } = await openFixture(testInfo);
  try {
    const start = page.getByRole("button", { name: "Start sending" });
    const photo = page.getByLabel("Campaign photo");
    const caption = "Same caption for photo and text";
    await page.getByLabel("Recipient phone numbers").fill("+12025550102\n+12025550107");
    await page.getByLabel("Default message", { exact: true }).fill(caption);
    await page.getByLabel("Everyone on this list opted in to these messages.").check();
    await photo.setInputFiles(campaignPhoto);
    await page.getByRole("button", { name: "Check first draft" }).click();
    await expect(page.locator("#status")).toContainText("photo and caption were verified");
    await chat.getByRole("button", { name: "Close photo preview" }).click();
    await start.click();
    const summary = page.locator("#results-summary");
    await expect(summary).toHaveText("2 submitted", { timeout: 27_000 });
    const actions = JSON.parse((await chat.locator("#photo-actions").textContent()) ?? "") as
      { phone: string; caption: string; bytes: number[]; at: number }[];
    expect(actions.map(({ phone, caption: text, bytes }) => ({ phone, text, bytes }))).toEqual([
      { phone: "+12025550102", text: caption, bytes: Array.from(photoBytes) },
      { phone: "+12025550107", text: caption, bytes: Array.from(photoBytes) },
    ]);
    expect(actions[1].at - actions[0].at).toBeGreaterThanOrEqual(15_000);
    await expect(chat.locator("#actions")).toBeEmpty();
    await start.click();
    await expect(summary).toHaveText("2 already submitted");

    await page.getByLabel("Recipient phone numbers").fill("+12025550102");
    const otherBytes = Buffer.concat([photoBytes, Buffer.from([0])]);
    await photo.setInputFiles({ ...campaignPhoto, buffer: otherBytes });
    await start.click();
    await expect(summary).toHaveText("1 submitted");
    await expect(chat.locator("#photo-actions")).toContainText(JSON.stringify(Array.from(otherBytes)));

    await page.getByRole("button", { name: "Remove photo" }).click();
    await start.click();
    await expect(chat.locator("#actions")).toContainText(caption);
  } finally {
    await context.close();
  }
});

test("photo queue fails closed on a changed chat and does not retry a send it cannot confirm", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  test.setTimeout(40_000);
  const { context, chat, page } = await openFixture(testInfo);
  try {
    const start = page.getByRole("button", { name: "Start sending" });
    const summary = page.locator("#results-summary");
    const phones = page.getByLabel("Recipient phone numbers");
    await phones.fill("+12025550108");
    await page.getByLabel("Default message", { exact: true }).fill("Test caption");
    await page.getByLabel("Everyone on this list opted in to these messages.").check();
    await page.getByLabel("Campaign photo").setInputFiles(campaignPhoto);
    await start.click();
    await expect(summary).toHaveText("1 failed");
    await expect(chat.locator("#photo-actions")).toBeEmpty();
    await chat.getByRole("button", { name: "Close photo preview" }).click();
    await phones.fill("+12025550105");
    await start.click();
    await expect(summary).toHaveText("1 uncertain", { timeout: 18_000 });
    await expect(page.locator("#status")).toContainText("Queue complete");
    const attempt = await chat.locator("#photo-actions").textContent();
    expect(attempt).toContain("+12025550105");
    await start.click();
    await expect(page.getByText("A prior attempt was unconfirmed.", { exact: false })).toBeVisible();
    await expect(chat.locator("#photo-actions")).toHaveText(attempt ?? "");
  } finally {
    await context.close();
  }
});

test("blocks both actions for invalid photos until the selection is removed", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  const { context, page } = await openFixture(testInfo);
  try {
    const photo = page.getByLabel("Campaign photo");
    const errors = page.getByRole("alert");
    const preview = page.getByRole("button", { name: "Check first draft" });
    const start = page.getByRole("button", { name: "Start sending" });
    await expect(photo).toBeVisible();
    for (const [buffer, error] of [
      [Buffer.from("not a real PNG"), "Choose a JPEG or PNG photo."],
      [Buffer.from("89504e470d0a1a0a", "hex"), "This photo could not be opened."],
      [Buffer.alloc(5 * 1024 * 1024 + 1), "Choose a photo no larger than 5 MiB."],
    ] as const) {
      await photo.setInputFiles({ name: "invalid.png", mimeType: "image/png", buffer });
      await expect(errors).toHaveText(error);
      await expect(preview).toBeDisabled();
      await expect(start).toBeDisabled();
    }
    await page.getByRole("button", { name: "Remove photo" }).click();
    await expect(preview).toBeEnabled();
    await expect(start).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("downloads an Excel template, automates uploaded rows, continues after errors and downloads results", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  test.setTimeout(70_000);
  const { context, chat, page } = await openFixture(testInfo);
  try {
    await page.getByLabel("Contact sheet").setInputFiles({
      name: "unreadable.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from("not a workbook"),
    });
    await expect(page.locator("#status")).toContainText("This Excel workbook could not be read.");
    await expect(page.getByRole("button", { name: "Start sending" })).toBeDisabled();
    await expect(page.locator("#draft")).toHaveAttribute("aria-busy", "false");

    const templateReady = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download Excel template" }).click();
    const template = await templateReady;
    expect(template.suggestedFilename()).toBe("xynes-contacts-template.xlsx");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile((await template.path())!);
    const contacts = workbook.getWorksheet("Contacts")!;
    contacts.addRows([
      ["+12025550107", "Asha Sen", "", "", "yes", "Form A", "June Meetup"],
      ["+12025550104", "Missing Number", "", "", "yes", "Form B", "June Meetup"],
      ["+12025550103", "Wrong Match", "", "", "yes", "Form C", "June Meetup"],
      ["+12025550105", "Unconfirmed Send", "", "", "yes", "Form D", "June Meetup"],
      ["+12025550102", "Ravi Das", "", "", "yes", "Form E", "June Meetup", "Hi ${first_name}, see you there!"],
      ["+12025550106", "Opted Out", "", "", "no", "", "June Meetup"],
    ]);
    const filename = testInfo.outputPath("filled-template.xlsx");
    await workbook.xlsx.writeFile(filename);

    await page.getByLabel("Default message", { exact: true }).fill("Hi ${first_name}, join us at ${event_name} 👋.");
    await page.getByLabel("Contact sheet").setInputFiles(filename);
    await expect(page.locator("#import-summary")).toContainText("5 ready · 1 excluded");
    await expect(page.getByRole("button", { name: "Start sending" })).toBeEnabled();
    await expect(page.locator("#import-preview")).toContainText("Hi Asha, join us at June Meetup 👋.");
    await expect(page.getByLabel("Recipient phone numbers")).toBeHidden();

    await page.clock.install();
    await page.getByLabel("Everyone on this list opted in to these messages.").check();
    await page.getByRole("button", { name: "Start sending" }).click();
    const status = page.locator("#status");
    for (const processed of [1, 2, 3, 4]) {
      await expect(status).toHaveText(`Processed ${processed} of 5 queued recipients.`, { timeout: 16_000 });
      // Only the extension clock is advanced. The WhatsApp fixture has its own real clock.
      await page.clock.fastForward(15_000);
    }
    await expect(status).toHaveText("Queue complete. See the results below.");
    const resultTable = page.getByRole("table", { name: "Results by source row" });
    for (const outcome of ["Submitted", "Not found", "Failed", "Uncertain", "Excluded"]) {
      await expect(resultTable.getByRole("cell", { name: outcome, exact: true })).toHaveCount(outcome === "Submitted" ? 2 : 1);
    }
    const actions = JSON.parse((await chat.locator("#actions").textContent()) ?? "[]") as { phone: string; text: string }[];
    expect(actions.map(({ phone, text }) => ({ phone, text }))).toEqual([
      { phone: "+12025550107", text: "Hi Asha, join us at June Meetup 👋." },
      { phone: "+12025550105", text: "Hi Unconfirmed, join us at June Meetup 👋." },
      { phone: "+12025550102", text: "Hi Ravi, see you there!" },
    ]);
    const reportReady = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download report" }).click();
    const report = await reportReady;
    const resultWorkbook = new ExcelJS.Workbook();
    await resultWorkbook.xlsx.readFile((await report.path())!);
    const results = resultWorkbook.getWorksheet("Results");
    expect(results?.getColumn("C").values).toEqual([
      undefined, "Outcome", "Submitted", "Not found", "Failed", "Uncertain", "Submitted", "Excluded",
    ]);
    expect(results?.getRow(4).values).toEqual([
      undefined, 4, "+12025550103", "Failed", "The open chat's phone number does not match.",
    ]);
  } finally {
    await context.close();
  }
});
