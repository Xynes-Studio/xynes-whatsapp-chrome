# Verification runbook

## Automated checks

Browser tests load the build into a fresh persistent profile with Playwright's bundled Chromium. Install it locally with `PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install chromium`. The test serves a synthetic WhatsApp page and uses a temporary test manifest grant to stand in for the operator's toolbar click. Keep automated tests independent of a real session. [Playwright extension testing](https://playwright.dev/docs/chrome-extensions)

| Command | Evidence |
| --- | --- |
| `pnpm install --frozen-lockfile` | A clean checkout resolves the committed dependencies. |
| `pnpm lint` and `pnpm typecheck` | Source and tests pass linting and static checks. |
| `pnpm test` | Phone validation, message preservation, duplicate rejection, pacing, stop behavior, manifest permissions, and 100-row import checks for Excel and CSV. |
| `pnpm build` | Built manifest and bundled assets form a loadable MV3 package. |
| `pnpm test:browser` | Preview makes zero submissions. Two synthetic sends keep the exact draft and the 15-second gap. The uploaded Excel flow continues after a missing number, a mismatch, and an uncertain attempt, then exports the results. |

Keep positive and negative fixture expectations in the repository. The 100-row valid fixture tests throughput and state accounting. A separate mixed fixture tests exclusions and opt-outs. Include at least one name with non-ASCII characters and a message with URL-sensitive characters. Use Playwright traces on failures with synthetic data only.

## Manual checks on Chrome Stable

1. **Install.** In a fresh Chrome profile, open `chrome://extensions`, enable Developer mode, and load the built folder. Check that the extension opens and review its permissions. [Chrome local installation](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
2. **Import and preview.** Use synthetic CSV and Excel fixtures. Verify the preview and row counts against the expected results. Try an unsupported file and confirm it blocks a new send while the previous report remains available.
3. **Live draft.** Use a WhatsApp account and recipient controlled by the tester. Sign in through WhatsApp Web, open the extension from that tab, and choose **Check first draft**. Confirm that the correct chat opens with the draft, including punctuation and emoji. This check ends before Send. The controlled live submission and receipt are separate M3 checks.
4. **Recover.** Close the chat before confirmation, restart Chrome, and reopen the queue. Check that unfinished work is visible and that completed rows stay complete. Try offline and signed-out cases. Verify that a failed or interrupted handoff remains unresolved until the operator reviews it.
5. **Finish and clear.** Work through a short campaign using only the keyboard for the extension controls. Clear the local campaign and confirm the state stays empty after restart. Repeat the install from the packaged artifact and rehearse using the previous build with synthetic data.

## Evidence and pilot

Record the story, commit, operating system, Chrome version, fixture ID, automated results, and manual pass or fail. For the pilot, record imported, rejected, queued, confirmed, skipped, and unresolved counts. Counts must reconcile. Keep screenshots and reports free of real contact data.

See the [observed WhatsApp Web contact flow](WHATSAPP-WEB-VERIFICATION.md) for the exact clicks and verification checkpoints.

EXT-01 evidence on macOS arm64. A clean frozen install, lint, type checking, five unit tests, the build, and the isolated Chromium scenario passed. Chrome Stable 159 loaded the unpacked extension and showed the live recipient fields. The first direct draft check exposed a chat-header selector mismatch. The updated selector passes the browser fixture. A repeat draft check in the live signed-in profile remains open. Test sends ran only against the fixture.

EXT-02 evidence on macOS arm64. The automated checks imported 100 contacts in each format. The Chromium fixture downloaded a blank workbook, filled and uploaded it, and processed personalized drafts through mixed outcomes. The downloaded report matched all six source rows. All submissions in that check went to the local fixture.

For a release, retain the last verified artifact and its version. If a wrong recipient, duplicate, or data loss is observed, pause operation and file a reproduction with synthetic data. Verify queue compatibility before loading an earlier build. If the older build cannot read current state, finish or reconcile the queue with the current build before changing versions.
