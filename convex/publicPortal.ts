// Public functions for the pages that need no account: /join, /renew/<token>
// and the member portal /m/<token>.
//
// Rules: nothing here lists members. Token functions return only the token
// holder's own record. Every mutation bounds its inputs, validates emails and
// is rate-limited per email or per member, plus a global ceiling.

import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import {
  activeStaff,
  capLengths,
  cleanEmail,
  cleanName,
  cleanPhone,
  cleanText,
  ensurePortalToken,
  hitRateLimit,
  isValidEmail,
  memberByToken,
  normalizeEmail,
  resolveSettings,
  userError,
} from "./lib/portal";
import { queueApplicationReceivedEmail, queuePortalLinkEmail } from "./lib/memberEmails";
import { buildReceipt, METHOD_LABEL, type ReceiptData } from "./lib/receipt";

type Ctx = QueryCtx | MutationCtx;

const HOUR = 3_600_000;
const DAY = 86_400_000;
const TERM_MS = 365 * DAY;

const preferenceValidator = v.union(v.literal("AtDoor"), v.literal("Check"), v.literal("Invoice"));

const GENERIC_OK = { ok: true as const };

async function findMemberByEmail(ctx: Ctx, rawEmail: string): Promise<Doc<"members"> | null> {
  const normalized = normalizeEmail(rawEmail);
  const trimmed = rawEmail.trim();
  for (const candidate of normalized === trimmed ? [normalized] : [normalized, trimmed]) {
    const rows = await ctx.db
      .query("members")
      .withIndex("by_email", (q) => q.eq("email", candidate))
      .take(5);
    if (rows.length > 0) return rows[0];
  }
  return null;
}

type PublicTier = {
  _id: Id<"membershipTiers">;
  name: string;
  description: string;
  annualDuesAmount: number;
  benefitsDescription: string | null;
  full: boolean;
};

async function publicTiers(ctx: Ctx): Promise<PublicTier[]> {
  const tiers = await ctx.db
    .query("membershipTiers")
    .withIndex("by_isActive", (q) => q.eq("isActive", true))
    .take(50);
  return tiers
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => ({
      _id: t._id,
      name: t.name,
      description: t.description,
      annualDuesAmount: t.annualDuesAmount,
      benefitsDescription: t.benefitsDescription ?? null,
      full: t.maxMembers !== undefined && t.currentMemberCount >= t.maxMembers,
    }));
}

async function activeTierOrThrow(ctx: MutationCtx, rawTierId: string): Promise<Doc<"membershipTiers">> {
  const tierId = ctx.db.normalizeId("membershipTiers", rawTierId);
  const tier = tierId ? await ctx.db.get(tierId) : null;
  if (!tier || !tier.isActive) throw userError("INVALID_TIER", "Please choose a membership type.");
  return tier;
}

async function notifyStaff(ctx: MutationCtx, title: string, message: string, link: string) {
  const staff = await activeStaff(ctx);
  const now = Date.now();
  for (const s of staff) {
    await ctx.db.insert("notifications", {
      userId: s._id,
      type: "SystemAlert",
      title,
      message,
      link,
      isRead: false,
      priority: "Normal",
      createdAt: now,
    });
  }
}

/** A Pending dues payment that already covers the term after this one. */
async function pendingRenewalPayment(ctx: Ctx, member: Doc<"members">): Promise<Doc<"duesPayments"> | null> {
  const payments = await ctx.db
    .query("duesPayments")
    .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
    .order("desc")
    .take(20);
  return payments.find((p) => p.status === "Pending" && p.periodEnd > member.renewalDate) ?? null;
}

// ─── /join ─────────────────────────────────────────────────────────────────

export const joinInfo = query({
  args: {},
  handler: async (ctx) => {
    const settings = await resolveSettings(ctx);
    return {
      orgName: settings.orgName,
      open: settings.publicJoinEnabled,
      paymentInstructions: settings.paymentInstructions,
      tiers: settings.publicJoinEnabled ? await publicTiers(ctx) : [],
    };
  },
});

export const join = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    zipCode: v.optional(v.string()),
    tierId: v.string(),
    paymentPreference: preferenceValidator,
    // Honeypot: hidden from people, filled in by naive bots.
    website: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    capLengths(args);
    // Bots get the same answer as people, so they learn nothing.
    if (args.website && args.website.trim() !== "") return GENERIC_OK;

    const settings = await resolveSettings(ctx);
    if (!settings.publicJoinEnabled) {
      throw userError("CLOSED", "Online sign-up is closed right now. Please contact us to join.");
    }

    const firstName = cleanName(args.firstName, "first name");
    const lastName = cleanName(args.lastName, "last name");
    const email = cleanEmail(args.email);
    const phone = cleanPhone(args.phone);
    const address = cleanText(args.address, 200);
    const city = cleanText(args.city, 100);
    const state = cleanText(args.state, 50);
    const zipCode = cleanText(args.zipCode, 20);
    const tier = await activeTierOrThrow(ctx, args.tierId);

    await hitRateLimit(ctx, "join:all", 300, HOUR, "We're getting a lot of sign-ups right now. Please try again in a little while.");
    await hitRateLimit(ctx, `join:email:${email}`, 3, DAY, "We already received a few requests for this email today. Please check your inbox.");

    // Checked before the member lookup so the answer never depends on whether the email is known.
    if (tier.maxMembers !== undefined && tier.currentMemberCount >= tier.maxMembers) {
      throw userError("TIER_FULL", `The ${tier.name} membership is full right now. Please choose another type.`);
    }

    const existing = await findMemberByEmail(ctx, email);
    if (existing) {
      // Don't reveal who is a member: same response, and the real owner of
      // the address gets their own link by email.
      await queuePortalLinkEmail(ctx, existing, { alreadyMember: true });
      return GENERIC_OK;
    }

    const now = Date.now();
    const memberId = await ctx.db.insert("members", {
      clerkId: "",
      firstName,
      lastName,
      email,
      phone,
      address,
      city,
      state,
      zipCode,
      tierId: tier._id,
      role: "Member",
      // Inactive until staff record the dues; then applyPaidDues activates it.
      status: "Inactive",
      joinDate: now,
      renewalDate: now,
      createdAt: now,
      source: "PublicJoin",
    });
    await ctx.db.patch(tier._id, { currentMemberCount: tier.currentMemberCount + 1 });

    const paymentId = await ctx.db.insert("duesPayments", {
      memberId,
      tierId: tier._id,
      amount: tier.annualDuesAmount,
      periodStart: now,
      periodEnd: now + TERM_MS,
      status: "Pending",
      notes: "Joined online. Waiting for payment.",
      createdAt: now,
      updatedAt: now,
      source: "PublicJoin",
      paymentPreference: args.paymentPreference,
    });

    const member = (await ctx.db.get(memberId))!;
    await ensurePortalToken(ctx, member);
    await notifyStaff(
      ctx,
      "New membership application",
      `${firstName} ${lastName} applied online for a ${tier.name} membership. Mark the dues paid when you receive them.`,
      `/dues/${paymentId}`
    );
    const payment = (await ctx.db.get(paymentId))!;
    await queueApplicationReceivedEmail(ctx, member, payment, tier, "JoinReceived");
    return GENERIC_OK;
  },
});

/** "Email me my membership link". Same answer whether or not the email is on file. */
export const requestPortalLink = mutation({
  args: { email: v.string(), website: v.optional(v.string()) },
  handler: async (ctx, args) => {
    capLengths(args);
    if (args.website && args.website.trim() !== "") return GENERIC_OK;
    const email = normalizeEmail(args.email);
    if (!isValidEmail(email)) throw userError("INVALID_EMAIL", "Please enter a valid email address.");
    await hitRateLimit(ctx, "link:all", 200, HOUR, "Too many requests right now. Please try again in a little while.");
    await hitRateLimit(ctx, `link:email:${email}`, 3, HOUR, "We already sent a link to this address recently. Please check your inbox.");
    const member = await findMemberByEmail(ctx, email);
    if (member && member.status !== "Suspended") await queuePortalLinkEmail(ctx, member);
    return GENERIC_OK;
  },
});

// ─── /m/<token> and /renew/<token> ─────────────────────────────────────────

function paymentSummary(p: Doc<"duesPayments">) {
  return {
    _id: p._id,
    amount: p.amount,
    status: p.status,
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    paymentDate: p.paymentDate ?? null,
    paymentMethod: p.paymentMethod ? METHOD_LABEL[p.paymentMethod] : null,
    receiptNumber: p.status === "Paid" ? (p.receiptNumber ?? null) : null,
    hasReceipt: p.status === "Paid",
  };
}

export const portal = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (args.token.length > 100) return null;
    const member = await memberByToken(ctx, args.token);
    if (!member) return null;
    const [tier, settings, payments, pending] = await Promise.all([
      ctx.db.get(member.tierId),
      resolveSettings(ctx),
      ctx.db
        .query("duesPayments")
        .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
        .order("desc")
        .take(50),
      pendingRenewalPayment(ctx, member),
    ]);
    return {
      member: {
        firstName: member.firstName,
        lastName: member.lastName,
        email: member.email,
        phone: member.phone ?? "",
        address: member.address ?? "",
        city: member.city ?? "",
        state: member.state ?? "",
        zipCode: member.zipCode ?? "",
        status: member.status,
        joinDate: member.joinDate,
        renewalDate: member.renewalDate,
        emailOptOut: member.emailOptOut === true,
      },
      tier: tier
        ? { name: tier.name, annualDuesAmount: tier.annualDuesAmount, benefitsDescription: tier.benefitsDescription ?? null }
        : null,
      payments: payments.map(paymentSummary),
      pendingRenewal: pending ? paymentSummary(pending) : null,
      canRenew: member.status !== "Suspended" && tier?.name !== "Lifetime",
      org: { name: settings.orgName, email: settings.orgEmail, phone: settings.orgPhone },
    };
  },
});

export const updatePortalProfile = mutation({
  args: {
    token: v.string(),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    zipCode: v.optional(v.string()),
    emailOptOut: v.boolean(),
  },
  handler: async (ctx, args) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { emailOptOut, ...text } = args;
    capLengths(text);
    const member = await memberByToken(ctx, args.token);
    if (!member) throw userError("INVALID_LINK", "This link is no longer valid. Ask us for a new one.");
    await hitRateLimit(ctx, `portal:update:${member._id}`, 20, HOUR, "Too many changes in a short time. Please try again later.");

    const patch = {
      phone: cleanPhone(args.phone),
      address: cleanText(args.address, 200),
      city: cleanText(args.city, 100),
      state: cleanText(args.state, 50),
      zipCode: cleanText(args.zipCode, 20),
      emailOptOut: args.emailOptOut,
    };
    await ctx.db.patch(member._id, patch);

    const changes: string[] = [];
    if ((member.phone ?? undefined) !== patch.phone) changes.push("phone");
    if ((member.address ?? undefined) !== patch.address || (member.city ?? undefined) !== patch.city ||
        (member.state ?? undefined) !== patch.state || (member.zipCode ?? undefined) !== patch.zipCode) changes.push("address");
    if ((member.emailOptOut === true) !== args.emailOptOut) {
      changes.push(args.emailOptOut ? "opted out of renewal emails" : "opted back in to renewal emails");
    }
    if (changes.length > 0) {
      await ctx.db.insert("auditLogs", {
        userId: member._id,
        action: "Update",
        entityType: "members",
        entityId: member._id,
        details: `Member updated their details from the membership page: ${changes.join(", ")}`,
        createdAt: Date.now(),
      });
    }
    return GENERIC_OK;
  },
});

export const portalReceipt = query({
  args: { token: v.string(), paymentId: v.string() },
  handler: async (ctx, args): Promise<ReceiptData | null> => {
    if (args.token.length > 100 || args.paymentId.length > 100) return null;
    const member = await memberByToken(ctx, args.token);
    if (!member) return null;
    const paymentId = ctx.db.normalizeId("duesPayments", args.paymentId);
    if (!paymentId) return null;
    const payment = await ctx.db.get(paymentId);
    if (!payment || payment.memberId !== member._id) return null;
    return await buildReceipt(ctx, payment);
  },
});

export const renewInfo = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    if (args.token.length > 100) return null;
    const member = await memberByToken(ctx, args.token);
    if (!member) return null;
    const [tier, settings, pending, tiers] = await Promise.all([
      ctx.db.get(member.tierId),
      resolveSettings(ctx),
      pendingRenewalPayment(ctx, member),
      publicTiers(ctx),
    ]);
    const now = Date.now();
    const start = Math.max(now, member.renewalDate);
    return {
      firstName: member.firstName,
      status: member.status,
      renewalDate: member.renewalDate,
      currentTierId: member.tierId,
      currentTierName: tier?.name ?? null,
      canRenew: member.status !== "Suspended" && tier?.name !== "Lifetime",
      pending: pending
        ? { amount: pending.amount, periodStart: pending.periodStart, periodEnd: pending.periodEnd, paymentPreference: pending.paymentPreference ?? null }
        : null,
      nextPeriod: { start, end: start + TERM_MS },
      // A member can always stay on their own tier, even when it is full.
      tiers: tiers.map((t) => (t._id === member.tierId ? { ...t, full: false } : t)),
      orgName: settings.orgName,
      paymentInstructions: settings.paymentInstructions,
    };
  },
});

export const requestRenewal = mutation({
  args: { token: v.string(), tierId: v.string(), paymentPreference: preferenceValidator },
  handler: async (ctx, args) => {
    capLengths(args);
    const member = await memberByToken(ctx, args.token);
    if (!member) throw userError("INVALID_LINK", "This link is no longer valid. Ask us for a new one.");
    await hitRateLimit(ctx, `renew:${member._id}`, 5, DAY, "We already received your renewal. Please check your email.");

    if (member.status === "Suspended") {
      throw userError("CONTACT_US", "Please contact us to renew your membership.");
    }
    const currentTier = await ctx.db.get(member.tierId);
    if (currentTier?.name === "Lifetime") {
      throw userError("LIFETIME", "Lifetime memberships don't need renewing.");
    }

    const existing = await pendingRenewalPayment(ctx, member);
    if (existing) return { ok: true as const, alreadyPending: true };

    const tier = await activeTierOrThrow(ctx, args.tierId);
    if (tier._id !== member.tierId && tier.maxMembers !== undefined && tier.currentMemberCount >= tier.maxMembers) {
      throw userError("TIER_FULL", `The ${tier.name} membership is full right now. Please choose another type.`);
    }

    const now = Date.now();
    const periodStart = Math.max(now, member.renewalDate);
    const paymentId = await ctx.db.insert("duesPayments", {
      memberId: member._id,
      tierId: tier._id,
      amount: tier.annualDuesAmount,
      periodStart,
      periodEnd: periodStart + TERM_MS,
      status: "Pending",
      notes: tier._id === member.tierId ? "Renewal requested online." : `Renewal requested online, changing to ${tier.name}.`,
      createdAt: now,
      updatedAt: now,
      source: "PublicRenewal",
      paymentPreference: args.paymentPreference,
    });

    await notifyStaff(
      ctx,
      "Membership renewal request",
      `${member.firstName} ${member.lastName} asked to renew (${tier.name}). Mark the dues paid when you receive them.`,
      `/dues/${paymentId}`
    );
    const payment = (await ctx.db.get(paymentId))!;
    await queueApplicationReceivedEmail(ctx, member, payment, tier, "RenewalReceived");
    return { ok: true as const, alreadyPending: false };
  },
});
