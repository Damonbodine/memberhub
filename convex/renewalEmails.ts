import { internalMutation, mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { getStaff, requireAdmin, requireStaff } from "./authHelpers";
import { resolveSettings } from "./lib/portal";
import { queueRenewalStageEmail } from "./lib/memberEmails";
import {
  RENEWAL_STAGES,
  STAGE_WINDOWS,
  scanRange,
  selectRenewalStage,
  type RenewalStage,
  type SkipReason,
} from "./lib/renewalStages";
import { BODY_MAX, DEFAULT_TEMPLATES, SUBJECT_MAX, unknownMergeFields } from "./lib/templates";

type Ctx = QueryCtx | MutationCtx;

const stageValidator = v.union(
  v.literal("Before60"),
  v.literal("Before30"),
  v.literal("Before7"),
  v.literal("ExpiryDay"),
  v.literal("Lapsed30")
);

const PAGE_SIZE = 100;

type Template = { stage: RenewalStage; subject: string; body: string; enabled: boolean; customized: boolean; updatedAt: number | null };

async function loadTemplates(ctx: Ctx): Promise<Record<RenewalStage, Template>> {
  const rows = await ctx.db.query("emailTemplates").take(20);
  const out = {} as Record<RenewalStage, Template>;
  for (const stage of RENEWAL_STAGES) {
    const row = rows.find((r) => r.stage === stage);
    out[stage] = row
      ? { stage, subject: row.subject, body: row.body, enabled: row.enabled, customized: true, updatedAt: row.updatedAt }
      : { stage, ...DEFAULT_TEMPLATES[stage], enabled: true, customized: false, updatedAt: null };
  }
  return out;
}

/** A Pending dues payment already covers the term after this one. */
async function hasPendingRenewal(ctx: Ctx, member: Doc<"members">): Promise<boolean> {
  const payments = await ctx.db
    .query("duesPayments")
    .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
    .order("desc")
    .take(20);
  return payments.some((p) => p.status === "Pending" && p.periodEnd > member.renewalDate);
}

async function alreadySent(ctx: Ctx, member: Doc<"members">, stage: RenewalStage): Promise<boolean> {
  const row = await ctx.db
    .query("renewalEmailSends")
    .withIndex("by_member_term_stage", (q) =>
      q.eq("memberId", member._id).eq("termEnd", member.renewalDate).eq("stage", stage)
    )
    .first();
  return row !== null;
}

function tierCache(ctx: Ctx) {
  const cache = new Map<Id<"membershipTiers">, Doc<"membershipTiers"> | null>();
  return async (id: Id<"membershipTiers">) => {
    if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
    return cache.get(id) ?? null;
  };
}

type Evaluation =
  | { kind: "none" }
  | { kind: "skip"; stage: RenewalStage; reason: SkipReason | "alreadySent" | "stageOff"; daysUntil: number }
  | { kind: "send"; stage: RenewalStage; daysUntil: number };

async function evaluate(
  ctx: Ctx,
  member: Doc<"members">,
  tier: Doc<"membershipTiers"> | null,
  templates: Record<RenewalStage, Template>,
  now: number
): Promise<Evaluation> {
  const pending = await hasPendingRenewal(ctx, member);
  const decision = selectRenewalStage(
    {
      renewalDate: member.renewalDate,
      status: member.status,
      tierName: tier?.name ?? "",
      email: member.email,
      emailOptOut: member.emailOptOut,
      renewalPending: pending,
    },
    now
  );
  if (!decision.stage) return { kind: "none" };
  const base = { stage: decision.stage, daysUntil: decision.daysUntil };
  if (decision.skip) return { kind: "skip", ...base, reason: decision.skip };
  if (await alreadySent(ctx, member, decision.stage)) return { kind: "skip", ...base, reason: "alreadySent" };
  if (!templates[decision.stage].enabled) return { kind: "skip", ...base, reason: "stageOff" };
  return { kind: "send", ...base };
}

// ─── Daily job ─────────────────────────────────────────────────────────────

/**
 * Walks members whose expiry falls near today, 100 at a time, and queues at
 * most one email per member per stage per membership term. Safe to run twice:
 * the renewalEmailSends row is written in the same transaction as the email.
 */
export const runDaily = internalMutation({
  args: { cursor: v.optional(v.string()), now: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ queued: number; done: boolean }> => {
    const settings = await resolveSettings(ctx);
    if (!settings.renewalEmailsEnabled || settings.emailHold) return { queued: 0, done: true };

    const now = args.now ?? Date.now();
    const range = scanRange(now);
    const templates = await loadTemplates(ctx);
    const getTier = tierCache(ctx);

    const page = await ctx.db
      .query("members")
      .withIndex("by_renewalDate", (q) => q.gte("renewalDate", range.from).lte("renewalDate", range.to))
      .paginate({ cursor: args.cursor ?? null, numItems: PAGE_SIZE });

    let queued = 0;
    for (const member of page.page) {
      const tier = await getTier(member.tierId);
      const result = await evaluate(ctx, member, tier, templates, now);
      if (result.kind !== "send") continue;
      const outboxId = await queueRenewalStageEmail(ctx, {
        member,
        tier,
        stage: result.stage,
        template: templates[result.stage],
        settings,
        now,
      });
      await ctx.db.insert("renewalEmailSends", {
        memberId: member._id,
        termEnd: member.renewalDate,
        stage: result.stage,
        outboxId,
        sentAt: now,
      });
      queued++;
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.renewalEmails.runDaily, { cursor: page.continueCursor, now });
    }
    return { queued, done: page.isDone };
  },
});

// ─── Staff preview ─────────────────────────────────────────────────────────

const PREVIEW_LIMIT = 2000;

export type PreviewRow = {
  memberId: Id<"members">;
  name: string;
  email: string;
  tierName: string;
  renewalDate: number;
  daysUntil: number;
  stage: RenewalStage;
  outcome: "send" | SkipReason | "alreadySent" | "stageOff";
};

export const preview = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getStaff(ctx))) return null;
    const settings = await resolveSettings(ctx);
    const now = Date.now();
    const range = scanRange(now);
    const templates = await loadTemplates(ctx);
    const getTier = tierCache(ctx);

    const members = await ctx.db
      .query("members")
      .withIndex("by_renewalDate", (q) => q.gte("renewalDate", range.from).lte("renewalDate", range.to))
      .take(PREVIEW_LIMIT + 1);
    const truncated = members.length > PREVIEW_LIMIT;

    const rows: PreviewRow[] = [];
    const counts = Object.fromEntries(RENEWAL_STAGES.map((s) => [s, 0])) as Record<RenewalStage, number>;
    const skipped: Record<string, number> = {};
    for (const member of members.slice(0, PREVIEW_LIMIT)) {
      const tier = await getTier(member.tierId);
      const result = await evaluate(ctx, member, tier, templates, now);
      if (result.kind === "none") continue;
      const outcome = result.kind === "send" ? "send" : result.reason;
      if (outcome === "send") counts[result.stage]++;
      else skipped[outcome] = (skipped[outcome] ?? 0) + 1;
      rows.push({
        memberId: member._id,
        name: `${member.firstName} ${member.lastName}`,
        email: member.email,
        tierName: tier?.name ?? "",
        renewalDate: member.renewalDate,
        daysUntil: result.daysUntil,
        stage: result.stage,
        outcome,
      });
    }
    rows.sort((a, b) => (a.outcome === "send" ? 0 : 1) - (b.outcome === "send" ? 0 : 1) || b.daysUntil - a.daysUntil);

    return {
      enabled: settings.renewalEmailsEnabled,
      emailHold: settings.emailHold,
      providerConfigured: !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM,
      wouldSend: Object.values(counts).reduce((a, b) => a + b, 0),
      counts,
      skipped,
      rows: rows.slice(0, 500),
      truncated,
    };
  },
});

export const recentSends = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getStaff(ctx))) return [];
    const sends = await ctx.db.query("renewalEmailSends").withIndex("by_sentAt").order("desc").take(50);
    const out = [];
    for (const s of sends) {
      const m = await ctx.db.get(s.memberId);
      out.push({
        _id: s._id,
        memberId: s.memberId,
        name: m ? `${m.firstName} ${m.lastName}` : "Deleted member",
        stage: s.stage,
        termEnd: s.termEnd,
        sentAt: s.sentAt,
      });
    }
    return out;
  },
});

// ─── Templates ─────────────────────────────────────────────────────────────

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getStaff(ctx))) return null;
    const templates = await loadTemplates(ctx);
    return RENEWAL_STAGES.map((stage) => ({ ...templates[stage], label: STAGE_WINDOWS[stage].label }));
  },
});

async function writeAudit(ctx: MutationCtx, userId: Id<"members">, action: "Update" | "Delete", entityId: string, details: string) {
  await ctx.db.insert("auditLogs", {
    userId,
    action,
    entityType: "emailTemplates",
    entityId,
    details,
    createdAt: Date.now(),
  });
}

export const saveTemplate = mutation({
  args: { stage: stageValidator, subject: v.string(), body: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const subject = args.subject.replace(/[\r\n]+/g, " ").trim();
    const body = args.body.replace(/\r\n/g, "\n").trim();
    if (!subject) throw new Error("Subject is required");
    if (!body) throw new Error("Message is required");
    if (subject.length > SUBJECT_MAX) throw new Error(`Subject must be ${SUBJECT_MAX} characters or fewer`);
    if (body.length > BODY_MAX) throw new Error(`Message must be ${BODY_MAX} characters or fewer`);
    const unknown = unknownMergeFields(subject + "\n" + body);
    if (unknown.length > 0) throw new Error(`Unknown merge field: ${unknown.map((f) => `{{${f}}}`).join(", ")}`);

    const existing = await ctx.db
      .query("emailTemplates")
      .withIndex("by_stage", (q) => q.eq("stage", args.stage))
      .first();
    const fields = { subject, body, enabled: args.enabled, updatedAt: Date.now(), updatedById: staff._id };
    let id: Id<"emailTemplates">;
    if (existing) {
      await ctx.db.patch(existing._id, fields);
      id = existing._id;
    } else {
      id = await ctx.db.insert("emailTemplates", { stage: args.stage, ...fields });
    }
    await writeAudit(ctx, staff._id, "Update", id, `Saved renewal email template ${args.stage}${args.enabled ? "" : " (turned off)"}`);
  },
});

export const resetTemplate = mutation({
  args: { stage: stageValidator },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const existing = await ctx.db
      .query("emailTemplates")
      .withIndex("by_stage", (q) => q.eq("stage", args.stage))
      .first();
    if (existing) {
      await ctx.db.delete(existing._id);
      await writeAudit(ctx, staff._id, "Delete", existing._id, `Reset renewal email template ${args.stage} to the default wording`);
    }
  },
});

// ─── Switches ──────────────────────────────────────────────────────────────

async function patchSettings(ctx: MutationCtx, patch: Partial<Doc<"orgSettings">>) {
  const settings = await ctx.db.query("orgSettings").first();
  if (settings) {
    await ctx.db.patch(settings._id, { ...patch, updatedAt: Date.now() });
    return settings._id;
  }
  return await ctx.db.insert("orgSettings", {
    orgName: "My Organization",
    orgEmail: "info@example.com",
    membershipYearStart: "January",
    gracePeriodDays: 30,
    firstReminderDays: 60,
    secondReminderDays: 30,
    finalReminderDays: 7,
    updatedAt: Date.now(),
    ...patch,
  });
}

/**
 * Turning the sequence on is an Admin decision; any staff member can pause it.
 */
export const setEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) => {
    const staff = args.enabled ? await requireAdmin(ctx) : await requireStaff(ctx);
    const id = await patchSettings(ctx, { renewalEmailsEnabled: args.enabled });
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Update",
      entityType: "orgSettings",
      entityId: id,
      details: args.enabled ? "Turned on automated renewal emails" : "Paused automated renewal emails",
      createdAt: Date.now(),
    });
  },
});

/**
 * Hold every outgoing email (renewal sequence, receipts, portal links).
 * Releasing the hold is Admin-only; any staff member can apply it.
 */
export const setHold = mutation({
  args: { hold: v.boolean() },
  handler: async (ctx, args) => {
    const staff = args.hold ? await requireStaff(ctx) : await requireAdmin(ctx);
    const id = await patchSettings(ctx, { emailHold: args.hold });
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Update",
      entityType: "orgSettings",
      entityId: id,
      details: args.hold ? "Paused all outgoing email" : "Resumed outgoing email",
      createdAt: Date.now(),
    });
    if (!args.hold) {
      const held = await ctx.db.query("outbox").withIndex("by_status", (q) => q.eq("status", "held")).take(1);
      return { heldWaiting: held.length > 0 };
    }
    return { heldWaiting: false };
  },
});

/** Prune old rate-limit counters. */
export const pruneRateLimits = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 2 * 86_400_000;
    const rows = await ctx.db.query("rateLimits").take(500);
    for (const row of rows) {
      if (row.windowStart < cutoff) await ctx.db.delete(row._id);
    }
  },
});
