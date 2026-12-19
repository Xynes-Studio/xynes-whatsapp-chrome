import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { createReport, createTemplate, prepareSheet, readContactSheet } from "../../src/campaign/sheet.ts";
import { resultFromReply } from "../../src/queue/results.ts";

const headings = ["Phone", "Full Name", "First Name", "WhatsApp Opt In", "Consent Source", "Event Name", "Message"];

test("renders shared and per-row drafts, then excludes invalid and conflicting rows", () => {
  const rows = prepareSheet([
    headings,
    ["+12025550101", "Asha Sen", "", "yes", "form A", "June Meetup"],
    ["+12025550102", "Ravi Das", "Rav", "yes", "form B", "June Meetup", "See you there, ${first_name} ${last_name}!"],
    ["+12025550103", "Always Excluded", "", "yes", "form C", "June Meetup"],
    ["+1 202 555 0103", "", "", "no", "", "June Meetup"],
    ["+12025550104", "Missing Field", "", "yes", "form D", ""],
    ["invalid", "Invalid Phone", "", "yes", "form E", "June Meetup"],
  ], "Hi ${first_name}, come to ${event_name}.");

  assert.deepEqual(rows.filter(row => !row.exclusion).map(({ message }) => message), [
    "Hi Asha, come to June Meetup.", "See you there, Rav Das!",
  ]);
  assert.match(rows[2].exclusion ?? "", /conflicting/);
  assert.match(rows[3].exclusion ?? "", /opt-in/);
  assert.match(rows[4].exclusion ?? "", /event_name/);
  assert.match(rows[5].exclusion ?? "", /phone number/);
});

test("imports 100 rows from both formats with correct source and draft values", async () => {
  const contacts = Array.from({ length: 100 }, (_, index) => [
    `+120255501${String(index).padStart(2, "0")}`, `Guest${index} Example`, "", "yes", "signup", "Meetup", "",
  ]);
  const rows = [headings, ...contacts];
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Instructions");
  workbook.addWorksheet("Contacts").addRows(rows);
  const files = [
    new File([await workbook.xlsx.writeBuffer()], "contacts.xlsx"),
    new File([rows.map(row => row.join(",")).join("\n")], "contacts.csv"),
  ];
  for (const file of files) {
    const result = prepareSheet(await readContactSheet(file), "Hi ${first_name} at ${event_name}.");
    assert.equal(result.length, 100);
    assert.equal(result.filter(row => row.exclusion).length, 0);
    assert.deepEqual([result[0].message, result[49].message, result[99].message], [
      "Hi Guest0 at Meetup.", "Hi Guest49 at Meetup.", "Hi Guest99 at Meetup.",
    ]);
    assert.deepEqual([result[0].row, result[99].row], [2, 101]);
  }
});

test("exports usable workbook headers and keeps report values as literal text", async () => {
  const template = new ExcelJS.Workbook();
  await template.xlsx.load(await createTemplate());
  const contacts = template.getWorksheet("Contacts");
  assert.equal(contacts?.getCell("A1").text, "phone");
  assert.equal(contacts?.getColumn("A").numFmt, "@");
  assert.ok(template.getWorksheet("Fields"));

  const literal = '=HYPERLINK("example")';
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await createReport([{ row: 7, phone: "+12025550101", outcome: "Uncertain", detail: literal }]));
  const results = workbook.getWorksheet("Results");
  assert.equal(results?.getCell("A2").value, 7);
  assert.equal(results?.getCell("B2").value, "+12025550101");
  assert.equal(results?.getCell("D2").type, ExcelJS.ValueType.String);
  assert.equal(results?.getCell("D2").text, literal);
});

test("reports known failures and uncertain sends distinctly", () => {
  assert.deepEqual([
    resultFromReply({ ok: true }).outcome,
    resultFromReply({ ok: false, kind: "not-found", error: "No match" }).outcome,
    resultFromReply({ ok: false, kind: "failed", error: "Wrong chat" }).outcome,
    resultFromReply({ ok: false, kind: "uncertain", error: "Reply lost" }).outcome,
  ], ["Submitted", "Not found", "Failed", "Uncertain"]);
});
