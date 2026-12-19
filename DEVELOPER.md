# Developer guide

## Build and ownership

- Use Manifest V3, TypeScript, Node 22.23.1, and pnpm 10.33.0. Use frozen installs and commit changes to the lockfile. The build bundles runtime assets into an unpacked extension in `dist/`. [Chrome Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
- Keep spreadsheet parsing, rendering, and queue rules independent of Chrome APIs. Keep browser storage and WhatsApp navigation at the edges so those rules can be tested without a browser. Use established parsers and phone normalization. Verify field and template parity against the existing CLI's documented behavior and synthetic fixtures.
- The operator opens the extension on a signed-in WhatsApp Web tab. Chrome grants temporary access through `activeTab`. The extension uses `scripting` for that tab and `storage` for the last run's local submission records. Test fixtures and review artifacts use synthetic data. [Chrome activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- The owner selected browser scripting for the local pilot. The controller verifies the international phone in contact info and the exact draft in the composer before using the visible Send button. A cleared composer and a new matching message record a submission. A missing number, a failed send, or an uncertain outcome is recorded against the row before the queue moves on. Local receipts prevent repeats for identical drafts already submitted or left uncertain. The queue is independent of the transport for a future Business API adapter. [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/)

## Story workflow

1. Start with the next unfinished story in the [MVP plan](docs/MVP.md). Put its acceptance criteria and relevant tests in the change description.
2. Branch from `main`, keep changes scoped to the story, and update the operator docs when behavior changes. Use synthetic fixtures for all automated runs.
3. Run the checks listed in the [verification runbook](docs/VERIFICATION.md). Record results and any blocked manual check with the commit and tested browser version.
4. Review the measurable exit criteria before marking the story complete. Complete each checkpoint before starting its dependent story.

Run the same checks locally as the [GitHub Actions workflow](.github/workflows/verify.yml). Hosted CI runs when the repository is connected to GitHub.
