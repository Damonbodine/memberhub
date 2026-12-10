import { internalAction, internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { getStaff, requireAdmin, requireStaff } from "./authHelpers";
import { resolveSettings } from "./lib/portal";

const RESEND_URL = "https://api.resend.com/emails";
const MAX_ATTEMPTS = 4;

type Claimed = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attempts: number;
  replyTo: string | null;
  hold: boolean;
};

// Takes a queued message for sending, so two runs never send it twice.
export const claim = internalMutation({
  args: { id: v.id("outbox"), force: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<Claimed | null> => {
    const msg = await ctx.db.get(args.id);
    if (!msg || msg.status !== "queued") return null;
    const attempts = msg.attempts + 1;
    await ctx.db.patch(args.id, { status: "sending", attempts });
    const settings = await resolveSettings(ctx);
    return {
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      attempts,
      replyTo: settings.orgEmail || null,
      // A staff member pressing "Send now" on one message overrides the hold.
      hold: settings.emailHold && !args.force,
    };
  },
});

export const finish = internalMutation({
  args: {
    id: v.id("outbox"),
    status: v.union(v.literal("sent"), v.literal("logged"), v.literal("held"), v.literal("failed")),
    providerId: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.id, {
      status: args.status,
      providerId: args.providerId,
      error: args.error,
      sentAt: args.status === "sent" || args.status === "logged" ? Date.now() : undefined,
    });
  },
});

export const requeue = internalMutation({
  args: { id: v.id("outbox"), error: v.string(), delayMs: v.number(), force: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<void> => {
    await ctx.db.patch(args.id, { status: "queued", error: args.error });
    await ctx.scheduler.runAfter(args.delayMs, internal.emails.send, { id: args.id, force: args.force });
  },
});

export const send = internalAction({
  args: { id: v.id("outbox"), force: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<void> => {
    const msg: Claimed | null = await ctx.runMutation(internal.emails.claim, { id: args.id, force: args.force });
    if (!msg) return;

    if (msg.hold) {
      await ctx.runMutation(internal.emails.finish, {
        id: args.id,
        status: "held",
        error: "Held because outgoing email is paused in Settings.",
      });
      return;
    }

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    if (!apiKey || !from) {
      await ctx.runMutation(internal.emails.finish, { id: args.id, status: "logged" });
      return;
    }

    const payload: Record<string, unknown> = {
      from,
      to: [msg.to],
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    };
    if (msg.replyTo) payload.reply_to = msg.replyTo;

    let error = "Unknown error";
    let retryable = true;
    try {
      const res = await fetch(RESEND_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          // Resend drops a repeat of the same key, so a retry never double-sends.
          "Idempotency-Key": `outbox-${args.id}-${msg.attempts > 1 ? "retry" : "first"}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = (await res.json().catch(() => ({}))) as { id?: string };
        await ctx.runMutation(internal.emails.finish, {
          id: args.id,
          status: "sent",
          providerId: typeof data.id === "string" ? data.id : undefined,
        });
        return;
      }
      const body = (await res.text().catch(() => "")).slice(0, 500);
      error = `Resend ${res.status}: ${body}`;
      retryable = res.status === 429 || res.status >= 500;
    } catch (e) {
      error = `Network error: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    }

    if (retryable && msg.attempts < MAX_ATTEMPTS) {
      // 1 min, 5 min, 25 min
      const delayMs = 60_000 * Math.pow(5, msg.attempts - 1);
      await ctx.runMutation(internal.emails.requeue, { id: args.id, error, delayMs, force: args.force });
    } else {
      await ctx.runMutation(internal.emails.finish, { id: args.id, status: "failed", error });
    }
  },
});

// ─── Staff Outbox ──────────────────────────────────────────────────────────

export type OutboxRow = Omit<Doc<"outbox">, "html" | "text"> & { memberName: string | null };

export const list = query({
  args: {},
  handler: async (
    ctx
  ): Promise<{ rows: OutboxRow[]; providerConfigured: boolean; emailHold: boolean; siteUrlConfigured: boolean }> => {
    const empty = { rows: [] as OutboxRow[], providerConfigured: false, emailHold: false, siteUrlConfigured: false };
    if (!(await getStaff(ctx))) return empty;
    const settings = await resolveSettings(ctx);
    const messages = await ctx.db.query("outbox").order("desc").take(300);
    const names = new Map<Id<"members">, string | null>();
    const rows: OutboxRow[] = [];
    for (const msg of messages) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { html, text, ...rest } = msg;
      let memberName: string | null = null;
      if (msg.memberId) {
        if (!names.has(msg.memberId)) {
          const m = await ctx.db.get(msg.memberId);
          names.set(msg.memberId, m ? `${m.firstName} ${m.lastName}` : null);
        }
        memberName = names.get(msg.memberId) ?? null;
      }
      rows.push({ ...rest, memberName });
    }
    return {
      rows,
      providerConfigured: !!process.env.RESEND_API_KEY && !!process.env.EMAIL_FROM,
      emailHold: settings.emailHold,
      siteUrlConfigured: !!process.env.SITE_URL,
    };
  },
});

// Members' private links are hidden when staff read a message: staff can
// resend or rotate a link from the member's page instead.
const PRIVATE_LINK = /\/(m|renew)\/[0-9a-f]{64}/g;
function redactLinks(s: string): string {
  return s.replace(PRIVATE_LINK, "/$1/[private-link]");
}

export const get = query({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<Doc<"outbox"> | null> => {
    if (!(await getStaff(ctx))) return null;
    const msg = await ctx.db.get(args.id);
    if (!msg) return null;
    return { ...msg, html: redactLinks(msg.html), text: redactLinks(msg.text) };
  },
});

/** "Send now" for a logged, held or failed message. */
export const retry = mutation({
  args: { id: v.id("outbox") },
  handler: async (ctx, args): Promise<void> => {
    await requireStaff(ctx);
    const msg = await ctx.db.get(args.id);
    if (!msg) throw new Error("Message not found");
    if ((await resolveSettings(ctx)).emailHold) {
      throw new Error("All email is paused. An Admin needs to resume email on the Renewal Emails page first.");
    }
    if (msg.status !== "failed" && msg.status !== "logged" && msg.status !== "held") {
      throw new Error("Only failed, held or logged messages can be sent again");
    }
    await ctx.db.patch(msg._id, { status: "queued", error: undefined, attempts: 0 });
    await ctx.scheduler.runAfter(0, internal.emails.send, { id: msg._id, force: true });
  },
});

/** Send every held message now (after the hold is lifted). Admin only. */
export const releaseHeld = mutation({
  args: {},
  handler: async (ctx): Promise<{ released: number; more: boolean }> => {
    await requireAdmin(ctx);
    const settings = await resolveSettings(ctx);
    if (settings.emailHold) throw new Error("Turn off the email hold first");
    const held = await ctx.db.query("outbox").withIndex("by_status", (q) => q.eq("status", "held")).take(101);
    const batch = held.slice(0, 100);
    for (const msg of batch) {
      await ctx.db.patch(msg._id, { status: "queued", error: undefined, attempts: 0 });
      await ctx.scheduler.runAfter(0, internal.emails.send, { id: msg._id });
    }
    return { released: batch.length, more: held.length > batch.length };
  },
});

/** Drop held messages without sending them. Admin only. */
export const discardHeld = mutation({
  args: {},
  handler: async (ctx): Promise<{ discarded: number }> => {
    await requireAdmin(ctx);
    const held = await ctx.db.query("outbox").withIndex("by_status", (q) => q.eq("status", "held")).take(200);
    for (const msg of held) {
      await ctx.db.patch(msg._id, { status: "failed", error: "Discarded by staff while email was paused." });
    }
    return { discarded: held.length };
  },
});
