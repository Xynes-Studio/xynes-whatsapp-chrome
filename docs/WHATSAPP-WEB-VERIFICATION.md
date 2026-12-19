# WhatsApp Web recipient verification

## Observed Chrome flow

The live check used one operator-controlled WhatsApp account and stopped before Send.

| Step | Action | What to verify |
| --- | --- | --- |
| 1 | In the signed-in WhatsApp Web tab, click **New chat** and enter the full international phone number. | The search field contains the requested number and the drawer shows one result. The result can display only the saved contact name. |
| 2 | Click that result. | The New chat drawer closes and the selected chat has a header and composer. A still-visible header from the previous chat is insufficient. |
| 3 | Click the chat header’s **Contact info** control. | The Contact info drawer opens. For the controlled contact, the international phone appears in the secondary title inside this drawer. The chat header and search result did not expose the full number. |
| 4 | Compare the displayed number with the source number. | Strip presentation separators and compare every digit, including the country code. A missing, ambiguous, or different number prevents the send. The search label and chat title can differ, including the `(You)` suffix. |
| 5 | Close Contact info and enter the draft in the composer. | Read the composer back and compare it to the rendered draft. The live check preserved punctuation, an accented character, and an emoji. The draft was then cleared. |
| 6 | On an authorized send, recheck the phone before clicking **Send**. | The queue labels a row **Submitted** when the composer clears and a new matching chat message appears. Delivery or read confirmation is a separate WhatsApp signal. If the result is ambiguous, record **Uncertain** and avoid a retry. |

## How to reproduce a verification failure

Record the step and whether the search drawer, current chat, or Contact info drawer was visible. If the exact number still needs another click in a different account layout, note the visible control and the field in which the number appears. Use a controlled account or redact the number and unrelated chats before sharing screenshots. A short walkthrough of these specific controls is sufficient for this check.

The browser fixture covers a search label that differs from the chat title, a delayed switch that temporarily leaves the previous chat header visible, an exact phone match, a wrong phone, and a draft preview with zero submissions.
