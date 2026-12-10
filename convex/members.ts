import { v } from "convex/values";
import { query, mutation, internalMutation } from "./_generated/server";
import { getStaff, getAdmin, getActiveMember, isStaff } from "./authHelpers";
import { withoutToken } from "./lib/portal";

async function writeAuditLog(ctx: any, userId: any, action: string, entityType: string, entityId: string, details?: string) {
  await ctx.db.insert("auditLogs", { userId, action, entityType, entityId, details, createdAt: Date.now() });
}

export const list = query({
  args: {
    status: v.optional(v.union(v.literal("Active"), v.literal("Inactive"), v.literal("Suspended"), v.literal("Expired"))),
    tierId: v.optional(v.id("membershipTiers")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    if (!(await getStaff(ctx))) return [];

    let membersQuery = ctx.db.query("members");

    if (args.status) {
      const members = await membersQuery.withIndex("by_status", (q: any) => q.eq("status", args.status)).order("desc").collect();
      const results = [];
      for (const member of members) {
        if (args.tierId && member.tierId !== args.tierId) continue;
        const tier = await ctx.db.get(member.tierId);
        results.push({ ...withoutToken(member), tierName: tier?.name ?? "Unknown" });
      }
      return results;
    }

    const members = await membersQuery.order("desc").collect();
    const results = [];
    for (const member of members) {
      if (args.tierId && member.tierId !== args.tierId) continue;
      const tier = await ctx.db.get(member.tierId);
      results.push({ ...withoutToken(member), tierName: tier?.name ?? "Unknown" });
    }
    return results;
  },
});

export const getById = query({
  args: { id: v.id("members") },
  handler: async (ctx, args) => {
    // Staff can open any member; everyone else only their own record.
    const caller = await getActiveMember(ctx);
    if (!caller) return null;
    if (caller._id !== args.id && !isStaff(caller)) return null;

    const member = await ctx.db.get(args.id);
    if (!member) return null;
    const tier = await ctx.db.get(member.tierId);
    return { ...withoutToken(member), tierName: tier?.name ?? "Unknown" };
  },
});

export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;

    const members = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
      .take(1);
    if (members.length === 0) return null;
    const member = members[0];
    const tier = await ctx.db.get(member.tierId);
    return { ...withoutToken(member), tierName: tier?.name ?? "Unknown" };
  },
});

export const create = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
    email: v.string(),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    zipCode: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    tierId: v.id("membershipTiers"),
    role: v.union(v.literal("Admin"), v.literal("StaffMember"), v.literal("BoardMember"), v.literal("Member")),
    status: v.union(v.literal("Active"), v.literal("Inactive"), v.literal("Suspended"), v.literal("Expired")),
    joinDate: v.number(),
    renewalDate: v.number(),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const caller = await getStaff(ctx);
    if (!caller) throw new Error("Unauthorized");
    if (args.role !== "Member" && caller.role !== "Admin") {
      throw new Error("Only an Admin can create staff or board accounts");
    }

    // C2: Check email uniqueness among Active/Inactive/Suspended members
    const existingByEmail = await ctx.db
      .query("members")
      .withIndex("by_email", (q: any) => q.eq("email", args.email))
      .collect();
    const duplicate = existingByEmail.find(
      (m: any) => m.status === "Active" || m.status === "Inactive" || m.status === "Suspended"
    );
    if (duplicate) throw new Error("A member with this email already exists");

    // C1: Check tier capacity
    const tier = await ctx.db.get(args.tierId);
    if (!tier) throw new Error("Membership tier not found");
    if (tier.maxMembers !== undefined && tier.currentMemberCount >= tier.maxMembers) {
      throw new Error("This membership tier is at capacity");
    }

    // The record is unclaimed until that person signs in with the same email
    // (see claimOrCreate); a Clerk ID never comes from the browser.
    const memberId = await ctx.db.insert("members", {
      ...args,
      clerkId: "",
      createdAt: Date.now(),
    });

    // Update tier member count
    await ctx.db.patch(args.tierId, { currentMemberCount: tier.currentMemberCount + 1 });

    // Get acting user for audit log
    const actingUsers = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
      .take(1);
    const actingUserId = actingUsers.length > 0 ? actingUsers[0]._id : memberId;

    await writeAuditLog(ctx, actingUserId, "Create", "members", memberId, `Created member ${args.firstName} ${args.lastName}`);

    return memberId;
  },
});

export const update = mutation({
  args: {
    id: v.id("members"),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    email: v.optional(v.string()),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    zipCode: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    tierId: v.optional(v.id("membershipTiers")),
    role: v.optional(v.union(v.literal("Admin"), v.literal("StaffMember"), v.literal("BoardMember"), v.literal("Member"))),
    renewalDate: v.optional(v.number()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const caller = await getActiveMember(ctx);
    if (!caller) throw new Error("Unauthorized");
    const callerIsStaff = isStaff(caller);
    if (args.id !== caller._id && !callerIsStaff) throw new Error("Unauthorized");

    const existing = await ctx.db.get(args.id);
    if (!existing) throw new Error("Member not found");

    const { id, ...fields } = args;
    const updates: Record<string, any> = {};
    for (const [key, val] of Object.entries(fields)) {
      if (val !== undefined) updates[key] = val;
    }

    // Members editing themselves can change contact details only.
    if (!callerIsStaff) {
      for (const key of ["tierId", "role", "renewalDate", "notes"]) delete updates[key];
    }
    // Role changes are Admin-only, and nobody changes their own role.
    if (updates.role !== undefined && updates.role === existing.role) delete updates.role;
    if (updates.role !== undefined) {
      if (caller.role !== "Admin") throw new Error("Only an Admin can change roles");
      if (args.id === caller._id) throw new Error("You can't change your own role");
    }

    // C1: If changing tier, check capacity
    if (updates.tierId && updates.tierId !== existing.tierId) {
      const newTierId = updates.tierId as typeof args.tierId;
      const newTier = await ctx.db.get(newTierId!);
      if (!newTier) throw new Error("Membership tier not found");
      if (newTier.maxMembers !== undefined && newTier.currentMemberCount >= newTier.maxMembers) {
        throw new Error("Target membership tier is at capacity");
      }
      // Decrement old tier, increment new tier
      const oldTier = await ctx.db.get(existing.tierId);
      if (oldTier) await ctx.db.patch(existing.tierId, { currentMemberCount: Math.max(0, oldTier.currentMemberCount - 1) });
      await ctx.db.patch(newTierId!, { currentMemberCount: newTier.currentMemberCount + 1 });
    }

    await ctx.db.patch(id, updates);

    const actingUsers = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
      .take(1);
    if (actingUsers.length > 0) {
      await writeAuditLog(ctx, actingUsers[0]._id, "Update", "members", id, `Updated member fields: ${Object.keys(updates).join(", ")}`);
    }
  },
});

export const updateStatus = mutation({
  args: {
    id: v.id("members"),
    status: v.union(v.literal("Active"), v.literal("Inactive"), v.literal("Suspended"), v.literal("Expired")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const caller = await getAdmin(ctx);
    if (!caller) throw new Error("Unauthorized");
    if (args.id === caller._id) throw new Error("You can't change your own status");

    const existing = await ctx.db.get(args.id);
    if (!existing) throw new Error("Member not found");

    const oldStatus = existing.status;
    await ctx.db.patch(args.id, { status: args.status });

    const actingUsers = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
      .take(1);
    if (actingUsers.length > 0) {
      await writeAuditLog(ctx, actingUsers[0]._id, "StatusChange", "members", args.id, `Status changed from ${oldStatus} to ${args.status}`);
    }
  },
});

export const remove = mutation({
  args: { id: v.id("members") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const caller = await getAdmin(ctx);
    if (!caller) throw new Error("Unauthorized");
    if (args.id === caller._id) throw new Error("You can't delete yourself");

    const existing = await ctx.db.get(args.id);
    if (!existing) throw new Error("Member not found");

    // Decrement tier count
    const tier = await ctx.db.get(existing.tierId);
    if (tier) await ctx.db.patch(existing.tierId, { currentMemberCount: Math.max(0, tier.currentMemberCount - 1) });

    await ctx.db.delete(args.id);

    const actingUsers = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q: any) => q.eq("clerkId", identity.tokenIdentifier))
      .take(1);
    if (actingUsers.length > 0) {
      await writeAuditLog(ctx, actingUsers[0]._id, "Delete", "members", args.id, `Deleted member ${existing.firstName} ${existing.lastName}`);
    }
  },
});

// Runs on sign-in. Identity comes from the verified Clerk session, never the browser.
// 1. Already linked: nothing to do.
// 2. Staff added this person (unclaimed record with the same verified email): link it,
//    keeping the role and status staff chose.
// 3. Otherwise: create an Inactive "Member" record. They see "Waiting for access"
//    until an Admin activates them.
export const claimOrCreate = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    const existing = await ctx.db
      .query("members")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
      .first();
    if (existing) return existing._id;

    const email = identity.email ?? "";
    if (email && identity.emailVerified !== false) {
      const unclaimed = (
        await ctx.db
          .query("members")
          .withIndex("by_email", (q) => q.eq("email", email))
          .take(10)
      ).filter((m) => m.clerkId === "");
      if (unclaimed.length === 1) {
        await ctx.db.patch(unclaimed[0]._id, { clerkId: identity.tokenIdentifier });
        await writeAuditLog(ctx, unclaimed[0]._id, "Login", "members", unclaimed[0]._id, "Linked sign-in to member record");
        return unclaimed[0]._id;
      }
    }

    // Every member needs a tier; use the first one, or a placeholder in a fresh deployment.
    let tier = await ctx.db.query("membershipTiers").withIndex("by_sortOrder").first();
    if (!tier) {
      const tierId = await ctx.db.insert("membershipTiers", {
        name: "Individual",
        description: "Default tier. Edit it in Settings.",
        annualDuesAmount: 0,
        currentMemberCount: 0,
        sortOrder: 0,
        isActive: false,
        createdAt: Date.now(),
      });
      tier = await ctx.db.get(tierId);
      if (!tier) throw new Error("Could not create a default tier");
    }

    const now = Date.now();
    const firstName = identity.givenName ?? identity.name?.split(" ")[0] ?? (email.split("@")[0] || "New");
    const lastName = identity.familyName ?? (identity.name?.split(" ").slice(1).join(" ") || "Member");
    const memberId = await ctx.db.insert("members", {
      clerkId: identity.tokenIdentifier,
      firstName,
      lastName,
      email,
      tierId: tier._id,
      role: "Member",
      status: "Inactive",
      joinDate: now,
      renewalDate: now + 365 * 24 * 60 * 60 * 1000,
      createdAt: now,
    });
    await ctx.db.patch(tier._id, { currentMemberCount: tier.currentMemberCount + 1 });
    await writeAuditLog(ctx, memberId, "Create", "members", memberId, "Self sign-up, waiting for activation");
    return memberId;
  },
});

// Bootstrap the first Admin in a fresh deployment. Not callable from the browser;
// run it from the Convex CLI after that person has signed in once:
//   npx convex run members:activateAdmin '{"email":"you@yourorg.org"}' --prod
export const activateAdmin = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const matches = (await ctx.db.query("members").take(1000)).filter(
      (m) => m.email.toLowerCase() === args.email.toLowerCase()
    );
    if (matches.length !== 1) {
      throw new Error(`Expected one member with that email, found ${matches.length}`);
    }
    await ctx.db.patch(matches[0]._id, { role: "Admin", status: "Active" });
    return matches[0]._id;
  },
});
