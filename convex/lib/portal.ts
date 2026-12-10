// Building blocks for the no-account member pages (/join, /renew, /m):
// input hygiene, portal tokens, abuse limits and org settings defaults.

import { ConvexError } from "convex/values";
import { MutationCtx, QueryCtx } from "../_generated/server";
import { Doc } from "../_generated/dataModel";
import { siteUrl } from "./email";

type Ctx = QueryCtx | MutationCtx;

// ─── Input hygiene ─────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@<>()",;:\\[\]]+@[^\s@<>()",;:\\[\]]+\.[a-z]{2,}$/i;

/** A user-facing error: its message reaches the browser even in production. */
export function userError(code: string, message: string): ConvexError<{ code: string; message: string }> {
  return new ConvexError({ code, message });
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length >= 6 && email.length <= 254 && EMAIL_RE.test(email);
}

export function cleanEmail(raw: string): string {
  const email = normalizeEmail(raw);
  if (!isValidEmail(email)) throw userError("INVALID_EMAIL", "Please enter a valid email address.");
  return email;
}

/** Collapse whitespace and drop control characters. */
export function cleanText(raw: string | undefined, max: number): string | undefined {
  if (raw === undefined) return undefined;
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  if (text.length > max) throw userError("TOO_LONG", `Please keep each field under ${max} characters.`);
  return text;
}

export function cleanName(raw: string, label: string): string {
  const name = cleanText(raw, 80);
  if (!name) throw userError("INVALID_NAME", `Please enter your ${label}.`);
  if (/[<>]/.test(name)) throw userError("INVALID_NAME", "Names can't contain < or >.");
  return name;
}

export function cleanPhone(raw: string | undefined): string | undefined {
  const phone = cleanText(raw, 30);
  if (!phone) return undefined;
  const digits = phone.replace(/\D/g, "");
  if (!/^[0-9+().\-\s]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
    throw userError("INVALID_PHONE", "Please enter a valid phone number, or leave it blank.");
  }
  return phone;
}

/** Throw before any work if a raw public input is absurdly long. */
export function capLengths(fields: Record<string, string | undefined>, max = 400): void {
  for (const value of Object.values(fields)) {
    if (value !== undefined && value.length > max) {
      throw userError("TOO_LONG", "Something in the form is too long.");
    }
  }
}

// ─── Portal tokens ─────────────────────────────────────────────────────────

/** 256 random bits as 64 hex characters, from the platform's CSPRNG. */
export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isWellFormedToken(token: string): boolean {
  return /^[0-9a-f]{64}$/.test(token);
}

/** The member who holds this portal token, or null for junk, rotated or unknown tokens. */
export async function memberByToken(ctx: Ctx, token: string): Promise<Doc<"members"> | null> {
  if (!isWellFormedToken(token)) return null;
  const member = await ctx.db
    .query("members")
    .withIndex("by_portalToken", (q) => q.eq("portalToken", token))
    .first();
  return member && member.portalToken === token ? member : null;
}

/** The member's portal token, creating one if they don't have it yet. */
export async function ensurePortalToken(ctx: MutationCtx, member: Doc<"members">): Promise<string> {
  // Re-read: the caller's copy may predate a token made earlier in this mutation.
  const fresh = (await ctx.db.get(member._id)) ?? member;
  if (fresh.portalToken && isWellFormedToken(fresh.portalToken)) return fresh.portalToken;
  const token = generateToken();
  await ctx.db.patch(member._id, { portalToken: token, portalTokenCreatedAt: Date.now() });
  return token;
}

export function portalUrl(token: string): string {
  return `${siteUrl()}/m/${token}`;
}

export function renewUrl(token: string): string {
  return `${siteUrl()}/renew/${token}`;
}

/** A member record without the secret token, for anything returned to a browser. */
export function withoutToken<T extends { portalToken?: string; portalTokenCreatedAt?: number }>(
  member: T
): Omit<T, "portalToken" | "portalTokenCreatedAt"> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { portalToken, portalTokenCreatedAt, ...rest } = member;
  return rest;
}

// ─── Abuse limits ──────────────────────────────────────────────────────────

/**
 * Fixed-window counter. Throws a user-facing error once `limit` is reached in
 * the window. Mutations are transactions, so a request that fails for any
 * other reason rolls its count back too.
 */
export async function hitRateLimit(
  ctx: MutationCtx,
  key: string,
  limit: number,
  windowMs: number,
  message = "Too many requests. Please wait a while and try again."
): Promise<void> {
  const now = Date.now();
  const row = await ctx.db
    .query("rateLimits")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row) {
    await ctx.db.insert("rateLimits", { key, windowStart: now, count: 1 });
    return;
  }
  if (row.windowStart + windowMs <= now) {
    await ctx.db.patch(row._id, { windowStart: now, count: 1 });
    return;
  }
  if (row.count >= limit) throw userError("RATE_LIMITED", message);
  await ctx.db.patch(row._id, { count: row.count + 1 });
}

// ─── Org settings ──────────────────────────────────────────────────────────

export type ResolvedSettings = {
  orgName: string;
  orgEmail: string;
  orgPhone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  zipCode: string | null;
  renewalEmailsEnabled: boolean;
  emailHold: boolean;
  publicJoinEnabled: boolean;
  paymentInstructions: string | null;
  duesTaxDeductible: boolean;
  taxId: string | null;
};

export async function resolveSettings(ctx: Ctx): Promise<ResolvedSettings> {
  const s = await ctx.db.query("orgSettings").first();
  return {
    orgName: s?.orgName ?? "Our organization",
    orgEmail: s?.orgEmail ?? "",
    orgPhone: s?.orgPhone ?? null,
    address: s?.address ?? null,
    city: s?.city ?? null,
    state: s?.state ?? null,
    zipCode: s?.zipCode ?? null,
    // Off until an Admin turns it on, so nothing is emailed by surprise.
    renewalEmailsEnabled: s?.renewalEmailsEnabled === true,
    emailHold: s?.emailHold === true,
    publicJoinEnabled: s?.publicJoinEnabled !== false,
    paymentInstructions: s?.paymentInstructions?.trim() || null,
    duesTaxDeductible: s?.duesTaxDeductible === true,
    taxId: s?.taxId?.trim() || null,
  };
}

export const PAYMENT_PREFERENCE_LABEL: Record<NonNullable<Doc<"duesPayments">["paymentPreference"]>, string> = {
  AtDoor: "Pay in person (cash or check at our next event or the office)",
  Check: "Mail a check",
  Invoice: "Send me an invoice",
};

/** Staff who should hear about public applications: active Admins and Staff Members. */
export async function activeStaff(ctx: Ctx): Promise<Doc<"members">[]> {
  const [admins, staff] = await Promise.all([
    ctx.db.query("members").withIndex("by_role", (q) => q.eq("role", "Admin")).take(50),
    ctx.db.query("members").withIndex("by_role", (q) => q.eq("role", "StaffMember")).take(50),
  ]);
  return [...admins, ...staff].filter((m) => m.status === "Active");
}
