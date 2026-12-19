import ExcelJS from "exceljs";
import { parse } from "csv-parse/browser/esm/sync";
import { normalizePhone, type Draft } from "../whatsapp/handoff.ts";

const columns = [
  ["phone", "Required. Enter the full international number as text, including + and the country code."],
  ["full_name", "Optional. Used to derive first and last names when those columns are blank."],
  ["first_name", "Optional. Takes priority over the first word of full_name."],
  ["last_name", "Optional. Takes priority over the remaining words of full_name."],
  ["whatsapp_opt_in", "Required. Use yes only for contacts who opted in to these messages."],
  ["consent_source", "Required. Use a reference to the recipient’s opt-in."],
  ["event_name", "Optional example of a custom column. Use ${event_name} in a message."],
  ["message", "Optional personalized template for this row. Overrides the default message in the extension."],
] as const;

const variable = /\$\{([a-z][a-z0-9_]*)\}/g;
const headerKey = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, "_");
const aliases = ["phone", "phone_number", "mobile", "mobile_number"];
const privateFields = new Set(["whatsapp_opt_in", "consent_source", "message"]);
const maxRows = 10_001;
const maxColumns = 100;

export type CampaignRow = Draft & { row: number; exclusion?: string };

export async function readContactSheet(file: File): Promise<string[][]> {
  if (file.size > 10 * 1024 * 1024) throw new Error("The contact file exceeds 10 MiB.");
  if (file.name.toLowerCase().endsWith(".csv")) {
    return parse(await file.text(), { bom: true, relax_column_count_less: true });
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) throw new Error("Upload an Excel (.xlsx) or CSV file.");

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error("This Excel workbook could not be read. Use the downloaded template or save the file as a new .xlsx in Excel.");
  }
  const sheet = workbook.getWorksheet("Contacts") ?? workbook.worksheets[0];
  if (!sheet) throw new Error("The workbook contains no worksheets.");
  if (sheet.rowCount > maxRows || sheet.columnCount > maxColumns) {
    throw new Error("Use up to 10,000 contact rows and 100 columns.");
  }
  return Array.from({ length: sheet.rowCount }, (_, index) => {
    const row = sheet.getRow(index + 1);
    return Array.from({ length: sheet.columnCount }, (_, column) => {
      const cell = row.getCell(column + 1);
      return cell.type === ExcelJS.ValueType.Formula ? "" : cell.text;
    });
  });
}

function readHeaders(headings: string[] | undefined) {
  if (!headings?.some(value => value.trim())) throw new Error("The sheet needs a header row.");
  const keys = headings.map(headerKey);
  const named = keys.filter(Boolean);
  if (new Set(named).size !== named.length) throw new Error("The sheet has duplicate column names.");
  const phoneKey = aliases.find(key => keys.includes(key));
  if (!phoneKey || !keys.includes("whatsapp_opt_in") || !keys.includes("consent_source")) {
    throw new Error("Include phone, whatsapp_opt_in, and consent_source columns.");
  }
  return { keys, phoneKey };
}

function renderMessage(template: string, values: Map<string, string>) {
  if (!template.trim()) return { message: "", exclusion: "No row message or default message." };
  if (template.replace(variable, "").includes("${")) {
    return { message: "", exclusion: "Invalid variable syntax. Use ${column_name}." };
  }
  let exclusion: string | undefined;
  const message = template.replace(variable, (_, name: string) => {
    const value = privateFields.has(name) ? undefined : values.get(name);
    if (!value) exclusion ??= `Missing or unsupported variable: ${name}.`;
    return value ?? "";
  });
  return { message, exclusion };
}

export function prepareSheet(rows: string[][], defaultMessage: string) {
  if (rows.length > maxRows || rows.some(row => row.length > maxColumns)) {
    throw new Error("Use up to 10,000 contact rows and 100 columns.");
  }
  const { keys, phoneKey } = readHeaders(rows[0]);
  const optedOut = new Set<string>();
  const seen = new Set<string>();
  const prepared: CampaignRow[] = [];

  for (const [index, cells] of rows.slice(1).entries()) {
    if (cells.every(value => !value.trim())) continue;
    const row = index + 2;
    const values = new Map(keys.map((key, column) => [key, cells[column]?.trim() ?? ""]));
    const phone = normalizePhone(values.get(phoneKey) ?? "");
    if (!phone) {
      prepared.push({ row, phone: "", message: "", exclusion: "Invalid or missing international phone number." });
      continue;
    }
    if (!["yes", "true", "1"].includes(values.get("whatsapp_opt_in")?.toLowerCase() ?? "") ||
        !values.get("consent_source")) {
      optedOut.add(phone);
      prepared.push({ row, phone, message: "", exclusion: "Missing WhatsApp opt-in or consent source." });
      continue;
    }

    const [first = "", ...rest] = (values.get("full_name") ?? "").split(/\s+/);
    const firstName = values.get("first_name") || first;
    const lastName = values.get("last_name") || rest.join(" ");
    values.set("first_name", firstName);
    values.set("last_name", lastName);
    values.set("full_name", values.get("full_name") || [firstName, lastName].filter(Boolean).join(" "));
    values.set("phone", phone);
    const rendered = renderMessage(values.get("message") || defaultMessage, values);
    const exclusion = rendered.exclusion ?? (seen.has(phone) ? "Duplicate phone number." : undefined);
    if (!exclusion) seen.add(phone);
    prepared.push({ row, phone, message: rendered.message, exclusion });
  }

  for (const item of prepared) {
    if (!item.exclusion && optedOut.has(item.phone)) {
      item.exclusion = "Another row for this phone has conflicting or incomplete consent.";
    }
  }
  return prepared;
}

export type Outcome = "Queued" | "Excluded" | "Submitted" | "Already submitted" |
  "Not found" | "Failed" | "Uncertain" | "Not attempted";

export type ReportRow = { row: number; phone: string; outcome: Outcome; detail: string };

function addTable(workbook: ExcelJS.Workbook, name: string, headers: readonly string[]) {
  const sheet = workbook.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.addRow([...headers]).font = { bold: true };
  sheet.columns.forEach(column => { column.width = 23; });
  return sheet;
}

export async function createTemplate() {
  const workbook = new ExcelJS.Workbook();
  const contacts = addTable(workbook, "Contacts", columns.map(([key]) => key));
  contacts.getColumn(1).numFmt = "@";
  contacts.getColumn(8).width = 45;
  const instructions = addTable(workbook, "Fields", ["Column", "How to use"]);
  instructions.getColumn(2).width = 90;
  for (const column of columns) instructions.addRow([...column]);
  instructions.addRow(["Custom columns", "Add columns and address them in templates using ${column_name}. Spaces and hyphens become underscores."]);
  instructions.addRow(["Examples", "Hi ${first_name}, you're invited to ${event_name}."]);
  return workbook.xlsx.writeBuffer();
}

export async function createReport(report: ReportRow[]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = addTable(workbook, "Results", ["Source row", "Phone", "Outcome", "Detail"]);
  sheet.getColumn(4).width = 75;
  for (const item of report) sheet.addRow([item.row, item.phone, item.outcome, item.detail]);
  return workbook.xlsx.writeBuffer();
}
