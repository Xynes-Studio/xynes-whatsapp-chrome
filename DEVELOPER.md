# Developer guide

## Build and ownership

- Use Manifest V3, TypeScript, and pnpm. Choose and pin the Node and pnpm versions in EXT-01, commit the lockfile, and use frozen installs in CI. Produce an unpacked extension in `dist/`. Embed runtime assets in the build. [Chrome Manifest V3](https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3)
- Keep spreadsheet parsing, rendering, and queue rules independent of Chrome APIs. Keep browser storage and WhatsApp navigation at the edges so those rules can be tested without a browser. Use established parsers and phone normalization. Verify field and template parity against the existing CLI's documented behavior and synthetic fixtures.
- Persist only fields needed for queueing and progress. Keep the queue in extension-local storage, provide a clear-data action, and use synthetic contact data in tests, logs, and review artifacts. Launch the official prefilled link for the requested row. Leave sign-in inside WhatsApp and keep the initial manifest limited to permissions the workflow needs. [Chrome extension security guidance](https://developer.chrome.com/docs/extensions/develop/security-privacy/stay-secure)
- The initial delivery path is the prefilled WhatsApp Web handoff followed by explicit send confirmation. EXT-01 records the decision on unattended submission against WhatsApp's supported surface and account requirements. Keep the queue contract independent of transport for a future Business API adapter. [WhatsApp click to chat](https://faq.whatsapp.com/5913398998672934/) · [WhatsApp Business Messaging Policy](https://whatsappbusiness.com/policy/)

## Story workflow

1. Start with the next unfinished story in the [MVP plan](docs/MVP.md). Put its acceptance criteria and relevant tests in the change description.
2. Branch from `main`, keep changes scoped to the story, and update the operator docs when behavior changes. Use synthetic fixtures for all automated runs.
3. Run the checks listed in the [verification runbook](docs/VERIFICATION.md). Record results and any blocked manual check with the commit and tested browser version.
4. Review the measurable exit criteria before marking the story complete. Complete each checkpoint before starting its dependent story.

EXT-01 introduces the package scripts and CI. Until then, the initial repository can be checked with `git diff --check` and by reviewing the scaffold and document links.
