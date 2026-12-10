// Renewal email wording: built-in defaults and merge fields. Pure functions,
// shared by the daily job and the staff template editor's live preview.

import type { RenewalStage } from "./renewalStages";

export const MERGE_FIELDS = [
  { key: "firstName", help: "Member's first name" },
  { key: "lastName", help: "Member's last name" },
  { key: "tierName", help: "Membership tier, e.g. Family" },
  { key: "duesAmount", help: "Annual dues for their tier, e.g. $75.00" },
  { key: "expiresOn", help: "Expiry date, e.g. March 3, 2027" },
  { key: "daysLeft", help: "Days until expiry (0 on the day, negative after)" },
  { key: "renewLink", help: "Their personal renewal page" },
  { key: "portalLink", help: "Their membership page (status, receipts, preferences)" },
  { key: "orgName", help: "Your organization's name" },
] as const;

export type MergeKey = (typeof MERGE_FIELDS)[number]["key"];
export type MergeValues = Record<MergeKey, string>;

export const SUBJECT_MAX = 200;
export const BODY_MAX = 5000;

export const DEFAULT_TEMPLATES: Record<RenewalStage, { subject: string; body: string }> = {
  Before60: {
    subject: "Your {{orgName}} membership renews on {{expiresOn}}",
    body: [
      "Hi {{firstName}},",
      "Thank you for being a {{tierName}} member of {{orgName}}. Your membership runs through {{expiresOn}}, so this is an early heads-up that renewal time is coming.",
      "You can renew any time from your personal page: {{renewLink}}",
      "Annual dues for your tier are {{duesAmount}}. If anything has changed, like your address or the tier that fits you best, you can update it there too.",
      "With thanks,",
      "The {{orgName}} team",
    ].join("\n\n"),
  },
  Before30: {
    subject: "One month left on your {{orgName}} membership",
    body: [
      "Hi {{firstName}},",
      "Your {{tierName}} membership expires on {{expiresOn}}. Renewing takes about a minute: {{renewLink}}",
      "Your support keeps our programs running. Thank you for being part of it.",
      "The {{orgName}} team",
    ].join("\n\n"),
  },
  Before7: {
    subject: "Your membership expires in {{daysLeft}} days",
    body: [
      "Hi {{firstName}},",
      "A quick reminder that your {{orgName}} membership expires on {{expiresOn}}. Renew here so there's no gap in your benefits: {{renewLink}}",
      "Already sent a check? Thank you. We'll update your record as soon as it arrives, and you can ignore this email.",
      "The {{orgName}} team",
    ].join("\n\n"),
  },
  ExpiryDay: {
    subject: "Your {{orgName}} membership has reached its renewal date",
    body: [
      "Hi {{firstName}},",
      "Your {{tierName}} membership was due for renewal on {{expiresOn}}. We'd love to keep you with us. You can renew here: {{renewLink}}",
      "If you have questions, just reply to this email.",
      "The {{orgName}} team",
    ].join("\n\n"),
  },
  Lapsed30: {
    subject: "We miss you at {{orgName}}",
    body: [
      "Hi {{firstName}},",
      "Your membership with {{orgName}} lapsed on {{expiresOn}}, and we miss having you as a member.",
      "If you'd like to rejoin, you can renew your {{tierName}} membership here: {{renewLink}}",
      "If now isn't the right time, no worries. Thank you for everything you've given to our community.",
      "The {{orgName}} team",
    ].join("\n\n"),
  },
};

/** Replace {{field}} with its value. Unknown fields are left as typed so staff spot typos in the preview. */
export function applyMergeFields(template: string, values: MergeValues): string {
  return template.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key as MergeKey] : match
  );
}

/** Merge fields in a template that we don't recognize (shown as warnings in the editor). */
export function unknownMergeFields(template: string): string[] {
  const known = new Set<string>(MERGE_FIELDS.map((f) => f.key));
  const found = new Set<string>();
  for (const m of template.matchAll(/\{\{\s*([a-zA-Z]+)\s*\}\}/g)) {
    if (!known.has(m[1])) found.add(m[1]);
  }
  return [...found];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "March 3, 2027", read in UTC to match the day counting in renewalStages.ts. */
export function formatLongDate(ms: number): string {
  const d = new Date(ms);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export function formatMoney(amount: number): string {
  return "$" + amount.toFixed(2);
}

export const SAMPLE_MERGE_VALUES: MergeValues = {
  firstName: "Jordan",
  lastName: "Sample",
  tierName: "Family",
  duesAmount: "$75.00",
  expiresOn: "March 3, 2027",
  daysLeft: "7",
  renewLink: "https://example.org/renew/sample",
  portalLink: "https://example.org/m/sample",
  orgName: "Riverside Community Association",
};
