import { MutationCtx, QueryCtx } from "./_generated/server";
import { Doc } from "./_generated/dataModel";

type Ctx = QueryCtx | MutationCtx;
type Role = Doc<"members">["role"];

/** The signed-in person's member record, whatever its status. */
export async function getCurrentMember(ctx: Ctx): Promise<Doc<"members"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return null;
  return await ctx.db
    .query("members")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.tokenIdentifier))
    .first();
}

/**
 * The signed-in member, only if their status is Active. Inactive (including new
 * sign-ups waiting for staff), Suspended and Expired accounts get null.
 */
export async function getActiveMember(ctx: Ctx): Promise<Doc<"members"> | null> {
  const member = await getCurrentMember(ctx);
  if (!member || member.status !== "Active") return null;
  return member;
}

async function getActiveWithRole(ctx: Ctx, roles: Role[]): Promise<Doc<"members"> | null> {
  const member = await getActiveMember(ctx);
  if (!member || !roles.includes(member.role)) return null;
  return member;
}

/** Admin or Staff Member: the people who run the organization's records. */
export async function getStaff(ctx: Ctx) {
  return await getActiveWithRole(ctx, ["Admin", "StaffMember"]);
}

export async function getAdmin(ctx: Ctx) {
  return await getActiveWithRole(ctx, ["Admin"]);
}

/** Staff plus Board Members, who see aggregate reports but not member records. */
export async function getReportViewer(ctx: Ctx) {
  return await getActiveWithRole(ctx, ["Admin", "StaffMember", "BoardMember"]);
}

export async function requireActiveMember(ctx: Ctx): Promise<Doc<"members">> {
  const member = await getActiveMember(ctx);
  if (!member) throw new Error("Unauthorized");
  return member;
}

export async function requireStaff(ctx: Ctx): Promise<Doc<"members">> {
  const member = await getStaff(ctx);
  if (!member) throw new Error("Unauthorized");
  return member;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"members">> {
  const member = await getAdmin(ctx);
  if (!member) throw new Error("Unauthorized");
  return member;
}

export function isStaff(member: Doc<"members">): boolean {
  return member.role === "Admin" || member.role === "StaffMember";
}
