# XYNES WhatsApp Chrome

A local Chrome tool for preparing and working through personalized event invitations using an existing WhatsApp Web session. The first use case is a spreadsheet of roughly 100 people who opted in to WhatsApp event updates. The Cloud API remains a future CRM integration.

## Run locally

```sh
pnpm install --frozen-lockfile
pnpm build
```

1. In Chrome, open `chrome://extensions`, enable Developer mode, and load the repository's `dist/` folder using **Load unpacked**.
2. Sign in to WhatsApp Web. From that tab, open **XYNES WhatsApp** using Chrome's extension toolbar.
3. Choose **Download Excel template**, fill the `Contacts` worksheet, then upload it as `.xlsx` or `.csv`. Use **Check first draft** to open the first eligible chat and verify the draft without sending. You can also paste numbers manually and use one shared draft.
4. Review the list and confirm that recipients opted in before choosing **Start sending**. Keep both tabs open. The extension checks the displayed phone number and draft before each Send attempt. It records individual results and waits 15 seconds before moving to the next recipient, even after a failed attempt. **Stop queue** stops before the next recipient.
5. Read the **Queue report** or choose **Download report** for the Excel results. The report includes source row, phone, outcome, and detail. Submitted means a matching message appeared in WhatsApp. An uncertain attempt stays in the report for review and is skipped on an exact rerun.

## Sheet fields

- Include `phone` as text in international format, `whatsapp_opt_in` as `yes`, and `consent_source` as a reference to the opt-in. The importer excludes invalid numbers, duplicates, and rows with missing consent. Conflicting consent excludes that number throughout the sheet.
- Use `full_name` or supply `first_name` and `last_name` explicitly. An explicit name wins over the whitespace-based fallback.
- Write a default draft in Chrome, such as `Hi ${first_name}, you're invited to ${event_name}.` A row's optional `message` field overrides that default. Add custom columns to provide other variable values. Header spaces and hyphens become underscores.
- The Excel template includes a **Fields** worksheet with column guidance. Upload up to 10,000 contact rows and 100 columns in a file up to 10 MiB. The extension reads the `Contacts` worksheet if present, or the first worksheet otherwise.

The Chrome tool uses WhatsApp Web's current interface, which can change independently of this build. Excel reports include contact numbers. Keep them with your private campaign files.

### Photo attachments

Select one optional **Campaign photo** (JPEG or PNG, up to 5 MiB). The rendered message becomes the caption; it is not sent as separate text. **Check first draft** verifies the first eligible recipient and opens an unsent photo preview. Close that preview in WhatsApp before starting the queue. WhatsApp may carry the caption back into the chat draft; the extension will reuse an exact match but will not overwrite a different draft.

Confirm opt-in and choose **Start sending** to queue the photo with each recipient's caption. Keep both tabs open and leave the WhatsApp chat and media editor untouched while the queue is running. If the controller cannot confirm the recipient, photo, or caption before sending, it does not click Send. Review **Uncertain** attempts in WhatsApp; the extension does not retry the same recipient, photo, and caption automatically. Remove the photo to switch back to the text queue.

## Project documents

- [One-page MVP stories](docs/MVP.md) covers sequence, milestones, and exit metrics.
- [Developer guide](DEVELOPER.md) describes code boundaries, permissions, and review workflow.
- [Verification runbook](docs/VERIFICATION.md) defines automated checks, manual smoke tests, and release evidence.

## Repository layout

| Path | Planned contents |
| --- | --- |
| `src/campaign/` | Spreadsheet import, row validation, consent checks, and variable rendering |
| `src/queue/` | Local campaign state, pause and resume, and outcome recording |
| `src/ui/` | Chrome toolbar entry point and operator interface |
| `src/whatsapp/` | WhatsApp Web controls, recipient validation, and pacing |
| `tests/unit/` | Focused import, rendering, queue, and URL tests |
| `tests/browser/` | Playwright tests against the unpacked extension and a mocked handoff |
| `tests/fixtures/` | Synthetic workbooks and expected results |
| `docs/` | MVP and verification runbook |

The existing XYNES WhatsApp CLI in `xynes/xynes-whatsapp-cli` provides a reference for columns and template syntax. The extension will keep a versioned campaign format so those concepts can carry into the CRM later.
