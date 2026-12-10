// Member CSV import and export (Admin only). The browser parses the file and
// guesses columns (src/lib/csv.ts); the server re-checks every row.

import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import { getAdmin, requireAdmin } from "./authHelpers";
import { isValidEmail, normalizeEmail } from "./lib/portal";

type Ctx = QueryCtx | MutationCtx;

const MAX_LOOKUP = 1000;
const MAX_BATCH = 200;
const DAY = 86_400_000;

async function findByEmail(ctx: Ctx, email: string): Promise<Doc<"members"> | null> {
  return await ctx.db
    .query("members")
    .withIndex("by_email", (q) => q.eq("email", email))
    .first();
}

/** Which of these emails already belong to a member (for the dry run). */
export const existingEmails = query({
  args: { emails: v.array(v.string()) },
  handler: async (ctx, args): Promise<string[]> => {
    if (!(await getAdmin(ctx))) return [];
    if (args.emails.length > MAX_LOOKUP) throw new Error(`Look up at most ${MAX_LOOKUP} emails at a time`);
    const found: string[] = [];
    for (const raw of args.emails) {
      if (raw.length > 254) continue;
      const email = normalizeEmail(raw);
      if (await findByEmail(ctx, email)) found.push(email);
    }
    return found;
  },
});

export const tiers = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getAdmin(ctx))) return [];
    const all = await ctx.db.query("membershipTiers").take(50);
    return all
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ _id: t._id, name: t.name, isActive: t.isActive }));
  },
});

const rowValidator = v.object({
  rowNumber: v.number(),
  firstName: v.string(),
  lastName: v.string(),
  email: v.string(),
  phone: v.optional(v.string()),
  tierName: v.optional(v.string()),
  joinDate: v.optional(v.number()),
  renewalDate: v.optional(v.number()),
});

type RowError = { rowNumber: number; message: string };

function clean(value: string | undefined, max: number): string | undefined {
  if (value === undefined) return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : undefined;
}

function plausibleDate(ms: number | undefined): number | undefined {
  if (ms === undefined || !Number.isFinite(ms)) return undefined;
  // 1900 to 2200
  if (ms < -2_208_988_800_000 || ms > 7_258_118_400_000) return undefined;
  return ms;
}

export const commitBatch = mutation({
  args: {
    rows: v.array(rowValidator),
    existing: v.union(v.literal("skip"), v.literal("update")),
    defaultTierId: v.id("membershipTiers"),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    if (args.rows.length > MAX_BATCH) throw new Error(`Send at most ${MAX_BATCH} rows at a time`);
    const defaultTier = await ctx.db.get(args.defaultTierId);
    if (!defaultTier) throw new Error("Default tier not found");

    const allTiers = await ctx.db.query("membershipTiers").take(50);
    const tierCounts = new Map<Id<"membershipTiers">, Doc<"membershipTiers">>(allTiers.map((t) => [t._id, t]));
    const tierByName = (name: string | undefined) => {
      if (!name) return null;
      const n = name.trim().toLowerCase();
      return allTiers.find((t) => t.name.toLowerCase() === n) ?? null;
    };

    const now = Date.now();
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: RowError[] = [];
    const seen = new Set<string>();

    for (const row of args.rows) {
      const email = normalizeEmail(row.email);
      const firstName = clean(row.firstName, 80);
      const lastName = clean(row.lastName, 80);
      if (!isValidEmail(email)) {
        errors.push({ rowNumber: row.rowNumber, message: "Missing or invalid email" });
        continue;
      }
      if (seen.has(email)) {
        skipped++;
        continue;
      }
      seen.add(email);
      if (row.tierName && !tierByName(row.tierName)) {
        errors.push({ rowNumber: row.rowNumber, message: `Unknown tier "${clean(row.tierName, 40)}"` });
        continue;
      }
      const tier = tierByName(row.tierName) ?? defaultTier;
      const phone = clean(row.phone, 30);
      const joinDate = plausibleDate(row.joinDate);
      const renewalDate = plausibleDate(row.renewalDate);

      const existing = await findByEmail(ctx, email);
      if (existing) {
        if (args.existing === "skip") {
          skipped++;
          continue;
        }
        const patch: Partial<Doc<"members">> = {};
        if (firstName) patch.firstName = firstName;
        if (lastName) patch.lastName = lastName;
        if (phone) patch.phone = phone;
        if (joinDate !== undefined) patch.joinDate = joinDate;
        if (renewalDate !== undefined) {
          patch.renewalDate = renewalDate;
          // Only plain members change status here; staff accounts are never locked out by an import.
          if (existing.role === "Member") {
            if (existing.status === "Expired" && renewalDate > now) patch.status = "Active";
            if (existing.status === "Active" && renewalDate <= now) patch.status = "Expired";
          }
        }
        if (row.tierName && tier._id !== existing.tierId) {
          const next = tierCounts.get(tier._id)!;
          if (next.maxMembers !== undefined && next.currentMemberCount >= next.maxMembers) {
            errors.push({ rowNumber: row.rowNumber, message: `${next.name} tier is full` });
            continue;
          }
          const prev = tierCounts.get(existing.tierId);
          if (prev) {
            const p = { ...prev, currentMemberCount: Math.max(0, prev.currentMemberCount - 1) };
            tierCounts.set(prev._id, p);
            await ctx.db.patch(prev._id, { currentMemberCount: p.currentMemberCount });
          }
          const n = { ...next, currentMemberCount: next.currentMemberCount + 1 };
          tierCounts.set(next._id, n);
          await ctx.db.patch(next._id, { currentMemberCount: n.currentMemberCount });
          patch.tierId = tier._id;
        }
        if (Object.keys(patch).length > 0) {
          await ctx.db.patch(existing._id, patch);
          updated++;
        } else {
          skipped++;
        }
        continue;
      }

      if (!firstName || !lastName) {
        errors.push({ rowNumber: row.rowNumber, message: "First and last name are required for new members" });
        continue;
      }
      const t = tierCounts.get(tier._id)!;
      if (t.maxMembers !== undefined && t.currentMemberCount >= t.maxMembers) {
        errors.push({ rowNumber: row.rowNumber, message: `${t.name} tier is full` });
        continue;
      }
      const join = joinDate ?? now;
      const expiry = renewalDate ?? join + 365 * DAY;
      await ctx.db.insert("members", {
        clerkId: "",
        firstName,
        lastName,
        email,
        phone,
        tierId: tier._id,
        role: "Member",
        status: expiry > now ? "Active" : "Expired",
        joinDate: join,
        renewalDate: expiry,
        createdAt: now,
        source: "Import",
      });
      const nt = { ...t, currentMemberCount: t.currentMemberCount + 1 };
      tierCounts.set(t._id, nt);
      await ctx.db.patch(t._id, { currentMemberCount: nt.currentMemberCount });
      created++;
    }

    if (created + updated > 0) {
      await ctx.db.insert("auditLogs", {
        userId: admin._id,
        action: "Create",
        entityType: "members",
        entityId: "import",
        details: `CSV import: ${created} created, ${updated} updated, ${skipped} skipped, ${errors.length} with errors`,
        createdAt: now,
      });
    }
    return { created, updated, skipped, errors };
  },
});

/** Rows for the members CSV export. */
export const exportRows = query({
  args: {},
  handler: async (ctx) => {
    if (!(await getAdmin(ctx))) return null;
    const members = await ctx.db.query("members").take(10_000);
    const tierNames = new Map<string, string>();
    for (const t of await ctx.db.query("membershipTiers").take(50)) tierNames.set(t._id, t.name);
    return members.map((m) => ({
      firstName: m.firstName,
      lastName: m.lastName,
      email: m.email,
      phone: m.phone ?? "",
      address: m.address ?? "",
      city: m.city ?? "",
      state: m.state ?? "",
      zipCode: m.zipCode ?? "",
      tier: tierNames.get(m.tierId) ?? "",
      role: m.role,
      status: m.status,
      joinDate: m.joinDate,
      renewalDate: m.renewalDate,
      emailOptOut: m.emailOptOut === true,
    }));
  },
});

export const logExport = mutation({
  args: { count: v.number() },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    await ctx.db.insert("auditLogs", {
      userId: admin._id,
      action: "Export",
      entityType: "members",
      entityId: "export",
      details: `Exported ${Math.max(0, Math.floor(args.count))} members to CSV`,
      createdAt: Date.now(),
    });
  },
});
