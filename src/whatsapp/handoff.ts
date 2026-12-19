import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export type Draft = { phone: string; message: string };

export function parseDrafts(rawPhones: string, message: string): Draft[] {
  const phones = rawPhones.split(/\r?\n/).map(phone => phone.trim()).filter(Boolean);
  if (!phones.length) throw new Error("Enter at least one international phone number.");
  if (!message.trim()) throw new Error("Enter a message draft.");

  const unique = new Set<string>();
  return phones.map((phoneText, index) => {
    const phone = /^\+[\d(). \u00a0-]+$/.test(phoneText)
      ? parsePhoneNumberFromString(phoneText, { extract: false })
      : undefined;
    if (!phone?.isValid()) {
      throw new Error(`Recipient ${index + 1} needs a valid international number starting with +.`);
    }
    if (unique.has(phone.number)) throw new Error(`Recipient ${index + 1} is a duplicate.`);
    unique.add(phone.number);
    return { phone: phone.number, message };
  });
}
