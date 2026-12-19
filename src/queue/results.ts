import type { ReportRow } from "../campaign/sheet.ts";

export type Receipt = { phone: string; message: string; state: "started" | "submitted" | "uncertain" };
export type Reply = { ok: true } | { ok: false; kind: "not-found" | "failed" | "uncertain"; error: string };

export const receiptKey = ({ phone, message }: Pick<Receipt, "phone" | "message">) =>
  JSON.stringify([phone, message]);

export function resultFromReply(reply: Reply): Pick<ReportRow, "outcome" | "detail"> {
  if (reply.ok) return { outcome: "Submitted", detail: "Matching message appeared in WhatsApp." };
  switch (reply.kind) {
    case "not-found": return { outcome: "Not found", detail: reply.error };
    case "uncertain": return { outcome: "Uncertain", detail: reply.error };
    default: return { outcome: "Failed", detail: reply.error };
  }
}
