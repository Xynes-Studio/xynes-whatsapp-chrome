# XYNES WhatsApp Chrome

A local Chrome tool for preparing and working through personalized event invitations using an existing WhatsApp Web session. The first use case is a spreadsheet of roughly 100 people who opted in to WhatsApp event updates. The Cloud API remains a future CRM integration.

This repository starts with planning and scaffolding. [EXT-01 in the MVP stories](docs/MVP.md) creates the first loadable extension and verifies the WhatsApp Web handoff.

## Project documents

- [One-page MVP stories](docs/MVP.md) covers sequence, milestones, and exit metrics.
- [Developer guide](DEVELOPER.md) describes code boundaries, permissions, and review workflow.
- [Verification runbook](docs/VERIFICATION.md) defines automated checks, manual smoke tests, and release evidence.

## Repository layout

| Path | Planned contents |
| --- | --- |
| `src/campaign/` | Spreadsheet import, row validation, consent checks, and variable rendering |
| `src/queue/` | Local campaign state, pause and resume, and outcome recording |
| `src/ui/` | Manifest V3 entry points and operator interface |
| `src/whatsapp/` | WhatsApp Web handoff and recipient URL construction |
| `tests/unit/` | Focused import, rendering, queue, and URL tests |
| `tests/browser/` | Playwright tests against the unpacked extension and a mocked handoff |
| `tests/fixtures/` | Synthetic workbooks and expected results |
| `docs/` | MVP and verification runbook |

The existing XYNES WhatsApp CLI in `xynes/xynes-whatsapp-cli` provides a reference for columns and template syntax. The extension will keep a versioned campaign format so those concepts can carry into the CRM later.
