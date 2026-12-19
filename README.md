# XYNES WhatsApp Chrome

A local Chrome tool for preparing and working through personalized event invitations using an existing WhatsApp Web session. The first use case is a spreadsheet of roughly 100 people who opted in to WhatsApp event updates. The Cloud API remains a future CRM integration.

## Run locally

```sh
pnpm install --frozen-lockfile
pnpm build
```

1. In Chrome, open `chrome://extensions`, enable Developer mode, and load the repository's `dist/` folder using **Load unpacked**.
2. Sign in to WhatsApp Web. From that tab, open **XYNES WhatsApp** using Chrome's extension toolbar.
3. Enter one international number per line and a shared draft. Use **Check first draft** to open the first chat and verify the draft without sending.
4. Review the list and confirm that recipients opted in before choosing **Start sending**. Keep both tabs open. The extension checks the displayed phone number and draft, clicks Send, and waits at least 15 seconds after a confirmed submission before processing the next recipient. **Stop queue** stops before the next recipient.

This foundation accepts pasted numbers and a shared message. [M2](docs/MVP.md) adds spreadsheet import and personalization. The Chrome tool uses WhatsApp Web's current interface, which can change independently of this build.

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
