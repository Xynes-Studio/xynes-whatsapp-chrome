import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export type Draft = { phone: string; message: string };
export type Photo = { name: string; mediaType: "image/jpeg" | "image/png"; base64: string };
export type Command = { type: "xynes-draft"; draft: Draft; send: boolean } |
  { type: "xynes-photo"; draft: Draft; photo: Photo; send: boolean };

export function normalizePhone(value: string) {
  const phoneText = value.trim();
  const phone = /^\+[\d(). \u00a0-]+$/.test(phoneText)
    ? parsePhoneNumberFromString(phoneText, { extract: false })
    : undefined;
  return phone?.isValid() ? phone.number : undefined;
}

export function parseDrafts(rawPhones: string, message: string): Draft[] {
  const phones = rawPhones.split(/\r?\n/).map(phone => phone.trim()).filter(Boolean);
  if (!phones.length) throw new Error("Enter at least one international phone number.");
  if (!message.trim()) throw new Error("Enter a message draft.");

  const unique = new Set<string>();
  return phones.map((phoneText, index) => {
    const phone = normalizePhone(phoneText);
    if (!phone) {
      throw new Error(`Recipient ${index + 1} needs a valid international number starting with +.`);
    }
    if (unique.has(phone)) throw new Error(`Recipient ${index + 1} is a duplicate.`);
    unique.add(phone);
    return { phone, message };
  });
}
