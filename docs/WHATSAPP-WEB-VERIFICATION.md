# WhatsApp Web recipient verification

## Observed Chrome flow

The live check used one operator-controlled WhatsApp account and stopped before Send.

| Step | Action | What to verify |
| --- | --- | --- |
| 1 | In the signed-in WhatsApp Web tab, click **New chat** and enter the full international phone number. | The search field contains the requested number and the drawer shows one result. The result can display only the saved contact name. |
| 2 | Click that result. | The New chat drawer closes and the selected chat has a header and composer. A still-visible header from the previous chat is insufficient. |
| 3 | Click the chat header’s **Contact info** control. | For the saved contact, the international phone appears in the secondary title. For the unsaved business, WhatsApp identifies the account with a **Block +number** control. Read its label only; do not click it. Ignore numbers in profile descriptions. |
| 4 | Compare the displayed number with the source number. | Strip presentation separators and compare every digit, including the country code. A missing, ambiguous, or different number prevents the send. The search label and chat title can differ, including the `(You)` suffix. |
| 5 | Close Contact info and enter the draft in the composer. | Read the composer back and compare it to the rendered draft. The live check preserved punctuation, an accented character, and an emoji. The draft was then cleared. |
| 6 | On an authorized send, recheck the phone before clicking **Send**. | The queue labels a row **Submitted** when the composer clears and a new matching chat message appears. Delivery or read confirmation is a separate WhatsApp signal. If the result is ambiguous, record **Uncertain** and avoid a retry. |

## How to reproduce a verification failure

Record the step and whether the search drawer, current chat, or Contact info drawer was visible. If the exact number still needs another click in a different account layout, note the visible control and the field in which the number appears. Use a controlled account or redact the number and unrelated chats before sharing screenshots. A short walkthrough of these specific controls is sufficient for this check.

On the live **Message yourself** result, a programmatic click on the outer result button left the New chat drawer open. Clicking the nested `message-yourself-row` closed the drawer. The controller targets the inner row when present and still waits for the drawer to close before checking Contact info. No live message was sent.

The saved non-self result also required clicking its nested `cell-frame-container`. The unsaved number appeared as a standalone result marked **Not in your contacts**; clicking it opened the business chat after a delay. Neither flow required saving the contact. After reloading the unpacked build in Chrome, **Check first draft** verified both live recipients and opened each chat with the exact unsent draft. No live message was sent.

To check the extension after reloading the build, open it from WhatsApp Web, enter one test number in **Recipient phone numbers**, provide a draft, and choose **Check first draft**. Confirm the intended chat and unchanged draft; stop before Send. Repeat for the other contact type. When using a private test workbook with unconfirmed consent, use its numbers for this manual preview rather than marking its rows opted in.

The browser fixture covers the nested self and saved rows, the standalone unsaved business result, delayed chat switches, and zero-send previews. The queue test submits synthetic messages to both contact types and rejects a mismatched business account even when its profile description contains the requested phone.

## Photo preview

In a controlled self-chat, **Attach → Photos & videos** opened a separate editor with **Add a caption**, the selected filename and **item 1 of 1**, the preview, and **Send 1 selected**. The footer's image input opened a different editor without a caption. The extension's isolated-world paste into the verified composer opened the correct editor in Chrome with the synthetic PNG and exact unsent caption.

One separately approved queue send produced the synthetic photo with its exact caption in Chrome's self-chat. The build used for that send reported **Uncertain** because it did not recognize the live outgoing photo markup. It did not retry. The confirmation check now uses the observed outgoing message container, image thumbnail, and dedicated caption. The fixture reproduces that markup; confirm the report on a fresh, separately approved self-chat send before using the queue with other recipients.

The isolated Chromium tests exercise exact caption and file bytes, refusal to overwrite a different draft, wrong or changed recipient, pre-existing editor, 15-second pacing, and deduplication of submitted or uncertain attempts. They reject inbound media as confirmation.
