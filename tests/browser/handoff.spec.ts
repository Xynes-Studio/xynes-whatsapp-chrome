import { cp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium, expect, test } from "@playwright/test";

test("browser verifies a draft, confirms two sends 15 seconds apart, and stops on phone mismatch", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Extensions require Chromium.");
  test.setTimeout(60_000);
  const extension = testInfo.outputPath("extension");
  await cp(resolve("dist"), extension, { recursive: true });
  const manifestFile = join(extension, "manifest.json");
  const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
  // Emulate the temporary grant from a toolbar click inside the isolated test browser.
  manifest.host_permissions = ["https://web.whatsapp.com/*"];
  await writeFile(manifestFile, JSON.stringify(manifest));

  const context = await chromium.launchPersistentContext(testInfo.outputPath("profile"), {
    channel: "chromium",
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
  });
  try {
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

    const phones = page.getByLabel("Recipient phone numbers");
    const message = page.getByLabel("Message", { exact: true });
    const status = page.getByRole("status");
    const draft = "Hi Asha 👋\nAre you joining us? Bring +1 & RSVP.";
    await phones.fill("+12025550101\n+12025550102");
    await message.fill(draft);
    await page.getByRole("button", { name: "Check first draft" }).click();
    await expect(status).toContainText("unsent draft were verified");
    await expect.poll(() => chat.getByRole("textbox", { name: "Composer" }).innerText()).toBe(draft);
    await expect(chat.locator("#actions")).toBeEmpty();

    await page.getByLabel("Everyone on this list opted in to these messages.").check();
    await page.getByRole("button", { name: "Start sending" }).click();
    await expect(status).toHaveText("Submitted 2 of 2 in WhatsApp.", { timeout: 24_000 });
    await phones.fill("+12025550101\n+12025550102\n+12025550103");
    await page.getByRole("button", { name: "Start sending" }).click();
    await expect(status).toContainText("phone number does not match");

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
