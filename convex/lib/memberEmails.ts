// The emails MemberHub sends to members. Each composer queues the message in
// the outbox and records it on the member's communication history.

import { MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { enqueueEmail, logAutomatedEmail, renderEmail, siteUrl } from "./email";
import {
  ensurePortalToken,
  PAYMENT_PREFERENCE_LABEL,
  portalUrl,
  renewUrl,
  resolveSettings,
  type ResolvedSettings,
} from "./portal";
import { addressLines, buildReceipt } from "./receipt";
import { applyMergeFields, formatLongDate, formatMoney, type MergeValues } from "./templates";
import { daysUntilExpiry, type RenewalStage } from "./renewalStages";

function preferencesFooter(token: string) {
  return { label: "Update your details or email preferences", url: portalUrl(token) };
}

function paymentNextSteps(settings: ResolvedSettings, preference: Doc<"duesPayments">["paymentPreference"]): string {
  const how = preference ? PAYMENT_PREFERENCE_LABEL[preference] : "Pay by cash or check";
  const lines = [`You chose: ${how}.`];
  if (settings.paymentInstructions) lines.push(settings.paymentInstructions);
  else if (preference === "Invoice") lines.push("We'll email you an invoice shortly.");
  else if (preference === "Check") {
    const address = addressLines(settings);
    lines.push(
      address.length > 0
        ? `Please make your check payable to ${settings.orgName} and mail it to ${address.join(", ")}.`
        : `Please make your check payable to ${settings.orgName}. Reply to this email if you need our mailing address.`
    );
  }
  lines.push("We'll email your receipt as soon as your payment is recorded.");
  return lines.join(" ");
}

async function queueAndLog(
  ctx: MutationCtx,
  member: Doc<"members">,
  kind: Doc<"outbox">["kind"],
  subject: string,
  rendered: { html: string; text: string },
  staffId?: Id<"members">
): Promise<Id<"outbox">> {
  const outboxId = await enqueueEmail(ctx, { kind, to: member.email, subject, ...rendered, memberId: member._id });
  await logAutomatedEmail(ctx, { memberId: member._id, subject, text: rendered.text, staffId });
  return outboxId;
}

export async function queuePortalLinkEmail(
  ctx: MutationCtx,
  member: Doc<"members">,
  opts: { staffId?: Id<"members">; alreadyMember?: boolean } = {}
): Promise<Id<"outbox">> {
  const settings = await resolveSettings(ctx);
  const token = await ensurePortalToken(ctx, member);
  const intro = opts.alreadyMember
    ? `Someone (hopefully you) used this email address on our membership sign-up form. You already have a membership record with ${settings.orgName}, so we didn't create a new one. Use your personal link below to check your status or renew.`
    : `Here is your personal link to your ${settings.orgName} membership. From there you can check your status and expiry date, renew, see your payments and receipts, and update your contact details.`;
  const body = [
    `Hi ${member.firstName},`,
    intro,
    "Keep this link private: anyone who has it can see your membership details. If you didn't ask for it, you can ignore this email.",
  ].join("\n\n");
  const subject = `Your ${settings.orgName} membership link`;
  const rendered = renderEmail({
    preheader: "Your personal membership page",
    body,
    cta: { label: "Open my membership", url: portalUrl(token) },
    orgName: settings.orgName,
  });
  return await queueAndLog(ctx, member, "PortalLink", subject, rendered, opts.staffId);
}

export async function queueApplicationReceivedEmail(
  ctx: MutationCtx,
  member: Doc<"members">,
  payment: Doc<"duesPayments">,
  tier: Doc<"membershipTiers">,
  kind: "JoinReceived" | "RenewalReceived"
): Promise<Id<"outbox">> {
  const settings = await resolveSettings(ctx);
  const token = await ensurePortalToken(ctx, member);
  const isJoin = kind === "JoinReceived";
  const subject = isJoin
    ? `Thanks for joining ${settings.orgName}: one more step`
    : `We received your ${settings.orgName} renewal`;
  const body = [
    `Hi ${member.firstName},`,
    isJoin
      ? `Thank you for applying to join ${settings.orgName} as a ${tier.name} member. Your membership starts as soon as we receive your dues.`
      : `Thank you for renewing your ${tier.name} membership. We'll extend your membership as soon as we receive your dues.`,
    paymentNextSteps(settings, payment.paymentPreference),
  ].join("\n\n");
  const rendered = renderEmail({
    preheader: isJoin ? "Your application is in." : "Your renewal is in.",
    body,
    details: [
      { label: "Tier", value: tier.name },
      { label: "Dues", value: formatMoney(payment.amount) },
      { label: "Period", value: `${formatLongDate(payment.periodStart)} to ${formatLongDate(payment.periodEnd)}` },
    ],
    cta: { label: "View my membership", url: portalUrl(token) },
    footerLink: preferencesFooter(token),
    orgName: settings.orgName,
  });
  return await queueAndLog(ctx, member, kind, subject, rendered);
}

export async function queueReceiptEmail(
  ctx: MutationCtx,
  payment: Doc<"duesPayments">,
  staffId?: Id<"members">
): Promise<Id<"outbox"> | null> {
  const member = await ctx.db.get(payment.memberId);
  if (!member || !member.email) return null;
  const receipt = await buildReceipt(ctx, payment);
  if (!receipt) return null;
  const token = await ensurePortalToken(ctx, member);
  const subject = `Receipt ${receipt.receiptNumber}: ${receipt.org.name} membership dues`;
  const rendered = renderEmail({
    preheader: `${formatMoney(receipt.amount)} received. Thank you!`,
    heading: "Thank you for your dues payment",
    body: [`Hi ${member.firstName},`, `We received your ${receipt.tierName} membership dues. Your membership is current through ${formatLongDate(receipt.periodEnd)}.`, receipt.taxLine].join("\n\n"),
    details: [
      { label: "Receipt", value: receipt.receiptNumber },
      { label: "Amount", value: formatMoney(receipt.amount) },
      ...(receipt.paymentDate ? [{ label: "Paid on", value: formatLongDate(receipt.paymentDate) }] : []),
      ...(receipt.paymentMethod ? [{ label: "Method", value: receipt.paymentMethod }] : []),
      { label: "Period", value: `${formatLongDate(receipt.periodStart)} to ${formatLongDate(receipt.periodEnd)}` },
    ],
    cta: { label: "View or print receipt", url: `${siteUrl()}/m/${token}/receipt/${payment._id}` },
    footerLink: preferencesFooter(token),
    orgName: receipt.org.name,
  });
  const id = await queueAndLog(ctx, member, "DuesReceipt", subject, rendered, staffId);
  await ctx.db.patch(payment._id, { receiptEmailedAt: Date.now() });
  return id;
}

export async function renewalMergeValues(
  ctx: MutationCtx,
  member: Doc<"members">,
  tier: Doc<"membershipTiers"> | null,
  settings: ResolvedSettings,
  now: number
): Promise<{ values: MergeValues; token: string }> {
  const token = await ensurePortalToken(ctx, member);
  return {
    token,
    values: {
      firstName: member.firstName,
      lastName: member.lastName,
      tierName: tier?.name ?? "member",
      duesAmount: formatMoney(tier?.annualDuesAmount ?? 0),
      expiresOn: formatLongDate(member.renewalDate),
      daysLeft: String(daysUntilExpiry(member.renewalDate, now)),
      renewLink: renewUrl(token),
      portalLink: portalUrl(token),
      orgName: settings.orgName,
    },
  };
}

export async function queueRenewalStageEmail(
  ctx: MutationCtx,
  args: {
    member: Doc<"members">;
    tier: Doc<"membershipTiers"> | null;
    stage: RenewalStage;
    template: { subject: string; body: string };
    settings: ResolvedSettings;
    now: number;
  }
): Promise<Id<"outbox">> {
  const { values, token } = await renewalMergeValues(ctx, args.member, args.tier, args.settings, args.now);
  // Merge values are plain text; renderEmail escapes everything.
  const subject = applyMergeFields(args.template.subject, values).replace(/\s+/g, " ").trim().slice(0, 200);
  const body = applyMergeFields(args.template.body, values);
  const rendered = renderEmail({
    preheader: subject,
    body,
    cta: { label: args.stage === "Lapsed30" ? "Rejoin" : "Renew my membership", url: values.renewLink },
    footer: `You're receiving this because you're a member of ${args.settings.orgName}.`,
    footerLink: { label: "Stop renewal reminders or update your details", url: portalUrl(token) },
    orgName: args.settings.orgName,
  });
  return await queueAndLog(ctx, args.member, args.stage, subject, rendered);
}
