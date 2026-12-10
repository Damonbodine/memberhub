// Stand-alone checks for the renewal email stage logic and the CSV helpers.
// Run:  npx esbuild scripts/test-renewal-stages.ts --bundle --platform=node --outfile=/tmp/test-renewal-stages.cjs && node /tmp/test-renewal-stages.cjs

import assert from "node:assert/strict";
import {
  DAY_MS,
  daysUntilExpiry,
  scanRange,
  selectRenewalStage,
  stageForDays,
  type StageCandidate,
} from "../convex/lib/renewalStages";
import { applyMergeFields, formatLongDate, SAMPLE_MERGE_VALUES, unknownMergeFields } from "../convex/lib/templates";
import { guessColumns, neutralizeCell, parseCsv, toCsv } from "../src/lib/csv";
import { buildImportRows } from "../src/lib/member-import";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

// Noon UTC on a fixed day, so "days until" is unambiguous.
const NOW = Date.UTC(2027, 2, 10, 12, 0, 0);
const at = (days: number, hourUtc = 0) => Date.UTC(2027, 2, 10 + days, hourUtc, 0, 0);

const base: StageCandidate = {
  renewalDate: at(60),
  status: "Active",
  tierName: "Individual",
  email: "fake.member@example.org",
  emailOptOut: false,
  renewalPending: false,
};
const pick = (over: Partial<StageCandidate>) => selectRenewalStage({ ...base, ...over }, NOW);

test("daysUntilExpiry counts whole UTC days", () => {
  assert.equal(daysUntilExpiry(at(60), NOW), 60);
  assert.equal(daysUntilExpiry(at(60, 23), NOW), 60);
  assert.equal(daysUntilExpiry(at(0, 1), NOW), 0);
  assert.equal(daysUntilExpiry(at(-30), NOW), -30);
});

test("exact boundaries pick the matching stage", () => {
  assert.equal(pick({ renewalDate: at(60) }).stage, "Before60");
  assert.equal(pick({ renewalDate: at(30) }).stage, "Before30");
  assert.equal(pick({ renewalDate: at(7) }).stage, "Before7");
  assert.equal(pick({ renewalDate: at(0) }).stage, "ExpiryDay");
  assert.equal(pick({ renewalDate: at(-30) }).stage, "Lapsed30");
});

test("one day outside each window", () => {
  assert.equal(pick({ renewalDate: at(61) }).stage, null);
  assert.equal(pick({ renewalDate: at(31) }).stage, "Before60");
  assert.equal(pick({ renewalDate: at(8) }).stage, "Before30");
  assert.equal(pick({ renewalDate: at(1) }).stage, "Before7");
  assert.equal(pick({ renewalDate: at(-1) }).stage, "ExpiryDay");
  assert.equal(pick({ renewalDate: at(-7) }).stage, null);
  assert.equal(pick({ renewalDate: at(-29) }).stage, null);
  assert.equal(pick({ renewalDate: at(-31) }).stage, "Lapsed30");
  assert.equal(pick({ renewalDate: at(-60) }).stage, null);
});

test("every day from +70 to -70 maps to at most one stage, in order", () => {
  const order = ["Before60", "Before30", "Before7", "ExpiryDay", "Lapsed30"];
  let last = -1;
  for (let d = 70; d >= -70; d--) {
    const s = stageForDays(d);
    if (s) {
      const i = order.indexOf(s);
      assert.ok(i >= last, `stage order at ${d}`);
      last = i;
    }
  }
});

test("renewed member (expiry pushed a year out) gets nothing", () => {
  const renewed = pick({ renewalDate: at(0) + 365 * DAY_MS });
  assert.equal(renewed.stage, null);
  assert.equal(renewed.skip, null);
});

test("a pending renewal payment stops the reminders", () => {
  assert.equal(pick({ renewalDate: at(7), renewalPending: true }).skip, "renewalPending");
});

test("opted-out members are skipped", () => {
  const d = pick({ renewalDate: at(30), emailOptOut: true });
  assert.equal(d.stage, "Before30");
  assert.equal(d.skip, "optedOut");
});

test("other skips: status, lifetime, missing email", () => {
  assert.equal(pick({ status: "Suspended" }).skip, "status");
  assert.equal(pick({ status: "Inactive" }).skip, "status");
  assert.equal(pick({ status: "Expired", renewalDate: at(-30) }).skip, null);
  assert.equal(pick({ tierName: "Lifetime" }).skip, "lifetime");
  assert.equal(pick({ email: "" }).skip, "noEmail");
});

test("scan range covers every window", () => {
  const r = scanRange(NOW);
  assert.ok(r.from <= at(-59, 23) && r.to >= at(60, 23));
});

test("merge fields fill in and unknown ones are reported", () => {
  const out = applyMergeFields("Hi {{firstName}}, renew by {{ expiresOn }}: {{renewLink}} {{oops}}", SAMPLE_MERGE_VALUES);
  assert.ok(out.startsWith(`Hi ${SAMPLE_MERGE_VALUES.firstName}, renew by ${SAMPLE_MERGE_VALUES.expiresOn}`));
  assert.ok(out.includes("{{oops}}"));
  assert.deepEqual(unknownMergeFields("{{firstName}} {{oops}}"), ["oops"]);
  assert.equal(formatLongDate(Date.UTC(2027, 2, 3)), "March 3, 2027");
});

test("CSV export neutralizes formulas", () => {
  for (const bad of ["=SUM(A1)", "+1", "-2", "@cmd", "\tx", "\rx"]) {
    assert.equal(neutralizeCell(bad), "'" + bad);
  }
  assert.equal(neutralizeCell("Jordan"), "Jordan");
  const csv = toCsv([["name", "note"], ["Fake, Person", 'said "hi"'], ["=1+1", "ok"]]);
  assert.equal(csv, 'name,note\r\n"Fake, Person","said ""hi"""\r\n\'=1+1,ok\r\n');
});

test("CSV parse handles quotes, newlines and header guessing", () => {
  const rows = parseCsv('First Name,Surname,E-mail Address,Membership Level,Expires\r\n"Sam ""S""",Sample,FAKE_sam@example.org,family,2027-05-01\n');
  assert.deepEqual(rows[1], ['Sam "S"', "Sample", "FAKE_sam@example.org", "family", "2027-05-01"]);
  const cols = guessColumns(rows[0]);
  assert.equal(cols.firstName, 0);
  assert.equal(cols.lastName, 1);
  assert.equal(cols.email, 2);
  assert.equal(cols.tier, 3);
  assert.equal(cols.renewalDate, 4);
  const one = guessColumns(["Name", "Email", "Joined", "Phone"]);
  assert.equal(one.fullName, 0);
  assert.equal(one.joinDate, 2);
  assert.equal(one.phone, 3);
});

test("import rows: dedupe by email, names, tiers and dates", () => {
  const data = parseCsv(
    [
      "Name,Email,Tier,Expires",
      "Sample Jordan,FAKE_one@example.org,Family,3/3/2027",
      '"Person, Fake",fake_one@EXAMPLE.org,Family,',
      "No Email,,Family,",
      "Bad Tier,fake_two@example.org,Platinum,",
      "Bad Date,fake_three@example.org,,31/31/2027",
      "Solo,fake_four@example.org,,",
    ].join("\n")
  );
  const out = buildImportRows(data.slice(1), guessColumns(data[0]), ["Individual", "Family"]);
  assert.equal(out.rows.length, 2);
  assert.deepEqual(
    { ...out.rows[0] },
    { rowNumber: 2, firstName: "Sample", lastName: "Jordan", email: "fake_one@example.org", tierName: "Family", renewalDate: Date.UTC(2027, 2, 3, 12) }
  );
  assert.equal(out.rows[1].email, "fake_four@example.org");
  assert.equal(out.rows[1].lastName, "");
  assert.equal(out.duplicates, 1);
  assert.equal(out.blank, 0); // parseCsv already drops empty lines
  assert.deepEqual(out.problems.map((p) => p.rowNumber), [3, 4, 5, 6]);
});

console.log(`\n${passed} tests passed`);
