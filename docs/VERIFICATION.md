# Verification runbook

## Automated checks

EXT-01 adds these commands and runs them in CI. Browser tests load the build into a fresh persistent profile with Playwright's bundled Chromium. Intercept WhatsApp navigation in tests and inspect the requested recipient and draft against synthetic expectations. Keep automated tests independent of a real session. [Playwright extension testing](https://playwright.dev/docs/chrome-extensions)

| Command | Evidence |
| --- | --- |
| `pnpm install --frozen-lockfile` | A clean checkout resolves the committed dependencies. |
| `pnpm lint` and `pnpm typecheck` | Source and tests pass linting and static checks. |
| `pnpm test` | CSV/XLSX parity, name fallback, variable substitution, duplicate and consent rules, and queue transitions. |
| `pnpm build` | Built manifest and bundled assets form a loadable MV3 package. |
| `pnpm test:browser` | Install, import, preview, open chat, reload, recover, and clear flows pass. |

Keep positive and negative fixture expectations in the repository. The 100-row valid fixture tests throughput and state accounting. A separate mixed fixture tests exclusions and opt-outs. Include at least one name with non-ASCII characters and a message with URL-sensitive characters. Use Playwright traces on failures with synthetic data only.

## Manual checks on Chrome Stable

1. **Install.** In a fresh Chrome profile, open `chrome://extensions`, enable Developer mode, and load the built folder. Check that the extension opens and review its permissions. [Chrome local installation](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
2. **Import and preview.** Use synthetic CSV and Excel fixtures. Verify the preview and row counts against the expected results. Try an unsupported file and confirm it leaves the existing queue intact.
3. **Handoff.** Use a WhatsApp account and recipient controlled by the tester. Sign in through WhatsApp Web, open the queued chat, and verify the recipient and draft before the tester presses Send. Confirm receipt on the controlled device and record the operator outcome in the queue.
4. **Recover.** Close the chat before confirmation, restart Chrome, and reopen the queue. Check that unfinished work is visible and that completed rows stay complete. Try offline and signed-out cases. Verify that a failed or interrupted handoff remains unresolved until the operator reviews it.
5. **Finish and clear.** Work through a short campaign using only the keyboard for the extension controls. Clear the local campaign and confirm the state stays empty after restart. Repeat the install from the packaged artifact and rehearse using the previous build with synthetic data.

## Evidence and pilot

Record the story, commit, operating system, Chrome version, fixture ID, automated results, and manual pass or fail. For the pilot, record imported, rejected, queued, confirmed, skipped, and unresolved counts. Counts must reconcile. Keep screenshots and reports free of real contact data.

For a release, retain the last verified artifact and its version. If a wrong recipient, duplicate, or data loss is observed, pause operation and file a reproduction with synthetic data. Verify queue compatibility before loading an earlier build. If the older build cannot read current state, finish or reconcile the queue with the current build before changing versions.
