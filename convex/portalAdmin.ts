// Staff controls for a member's self-service link (/m/<token>).

import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { getStaff, requireStaff } from "./authHelpers";
import { generateToken, hitRateLimit, isValidEmail, normalizeEmail } from "./lib/portal";
import { queuePortalLinkEmail } from "./lib/memberEmails";

export const status = query({
  args: { memberId: v.id("members") },
  handler: async (ctx, args) => {
    if (!(await getStaff(ctx))) return null;
    const member = await ctx.db.get(args.memberId);
    if (!member) return null;
    const lastLink = await ctx.db
      .query("outbox")
      .withIndex("by_memberId", (q) => q.eq("memberId", member._id))
      .order("desc")
      .take(30);
    const sent = lastLink.find((m) => m.kind === "PortalLink");
    // The token itself is never sent to the browser, even to staff.
    return {
      hasLink: !!member.portalToken,
      linkCreatedAt: member.portalTokenCreatedAt ?? null,
      lastLinkEmailAt: sent ? sent._creationTime : null,
      lastLinkEmailStatus: sent ? sent.status : null,
      emailOptOut: member.emailOptOut === true,
      emailValid: isValidEmail(normalizeEmail(member.email)),
    };
  },
});

export const sendLink = mutation({
  args: { memberId: v.id("members") },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const member = await ctx.db.get(args.memberId);
    if (!member) throw new Error("Member not found");
    if (!isValidEmail(normalizeEmail(member.email))) throw new Error("This member has no valid email address");
    await hitRateLimit(ctx, `staff:link:${member._id}`, 5, 3_600_000, "This member was sent several links in the last hour. Please wait before sending another.");
    await queuePortalLinkEmail(ctx, member, { staffId: staff._id });
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Update",
      entityType: "members",
      entityId: member._id,
      details: "Emailed the member their membership page link",
      createdAt: Date.now(),
    });
  },
});

/** Make a new link and stop the old one working. Optionally email the new one. */
export const rotateLink = mutation({
  args: { memberId: v.id("members"), email: v.boolean() },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const member = await ctx.db.get(args.memberId);
    if (!member) throw new Error("Member not found");
    await ctx.db.patch(member._id, { portalToken: generateToken(), portalTokenCreatedAt: Date.now() });
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Update",
      entityType: "members",
      entityId: member._id,
      details: "Replaced the member's membership page link (old link stopped working)",
      createdAt: Date.now(),
    });
    if (args.email && isValidEmail(normalizeEmail(member.email))) {
      const fresh = (await ctx.db.get(member._id))!;
      await queuePortalLinkEmail(ctx, fresh, { staffId: staff._id });
    }
  },
});

export const setEmailOptOut = mutation({
  args: { memberId: v.id("members"), optOut: v.boolean() },
  handler: async (ctx, args) => {
    const staff = await requireStaff(ctx);
    const member = await ctx.db.get(args.memberId);
    if (!member) throw new Error("Member not found");
    await ctx.db.patch(member._id, { emailOptOut: args.optOut });
    await ctx.db.insert("auditLogs", {
      userId: staff._id,
      action: "Update",
      entityType: "members",
      entityId: member._id,
      details: args.optOut ? "Turned off renewal emails for this member" : "Turned renewal emails back on for this member",
      createdAt: Date.now(),
    });
  },
});
