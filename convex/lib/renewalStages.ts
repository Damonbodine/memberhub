// Which renewal email (if any) a member is due today. Pure functions only, no
// Convex imports, so the same logic runs in the daily job, the staff preview
// and the stand-alone test script (scripts/test-renewal-stages.ts).

export const RENEWAL_STAGES = ["Before60", "Before30", "Before7", "ExpiryDay", "Lapsed30"] as const;
export type RenewalStage = (typeof RENEWAL_STAGES)[number];

export const DAY_MS = 86_400_000;

/**
 * Each stage covers a window of "days until expiry" (upper bound inclusive,
 * lower bound exclusive). A member in a window gets that stage's email once
 * per membership term. The windows mean a day the job missed (or a pause)
 * is caught up the next day instead of skipped, while a member who is already
 * past a stage never gets its email late (60 days out is never sent at 20).
 */
export const STAGE_WINDOWS: Record<RenewalStage, { label: string; from: number; to: number }> = {
  Before60: { label: "60 days before expiry", from: 60, to: 30 },
  Before30: { label: "30 days before expiry", from: 30, to: 7 },
  Before7: { label: "7 days before expiry", from: 7, to: 0 },
  ExpiryDay: { label: "On the expiry day", from: 0, to: -7 },
  Lapsed30: { label: "30 days after lapsing", from: -30, to: -60 },
};

/** Whole UTC calendar days from `now` to `renewalDate` (negative once past). */
export function daysUntilExpiry(renewalDate: number, now: number): number {
  return Math.floor(renewalDate / DAY_MS) - Math.floor(now / DAY_MS);
}

export function stageForDays(days: number): RenewalStage | null {
  for (const stage of RENEWAL_STAGES) {
    const w = STAGE_WINDOWS[stage];
    if (days <= w.from && days > w.to) return stage;
  }
  return null;
}

export type SkipReason =
  | "status" // Inactive (applicant who never paid) or Suspended
  | "lifetime" // Lifetime tier never expires
  | "noEmail"
  | "optedOut"
  | "renewalPending"; // already asked to renew, waiting on payment

export type StageCandidate = {
  renewalDate: number;
  status: "Active" | "Inactive" | "Suspended" | "Expired";
  tierName: string;
  email: string;
  emailOptOut?: boolean;
  /** A Pending dues payment already covers the next term. */
  renewalPending: boolean;
};

export type StageDecision = {
  /** The window the member is in, or null when they are in none. */
  stage: RenewalStage | null;
  daysUntil: number;
  /** Set when the member is in a window but must not be emailed. */
  skip: SkipReason | null;
};

/**
 * Decide the renewal email for one member today. The caller still checks the
 * renewalEmailSends table so a stage is sent at most once per term.
 *
 * A member who renews has a later renewalDate, so they fall out of every
 * window until 60 days before the new expiry: the sequence stops by itself.
 */
export function selectRenewalStage(member: StageCandidate, now: number): StageDecision {
  const daysUntil = daysUntilExpiry(member.renewalDate, now);
  const stage = stageForDays(daysUntil);
  if (!stage) return { stage: null, daysUntil, skip: null };

  let skip: SkipReason | null = null;
  if (member.status !== "Active" && member.status !== "Expired") skip = "status";
  else if (member.tierName === "Lifetime") skip = "lifetime";
  else if (!member.email || !member.email.includes("@")) skip = "noEmail";
  else if (member.emailOptOut) skip = "optedOut";
  else if (member.renewalPending) skip = "renewalPending";
  return { stage, daysUntil, skip };
}

/** The renewalDate range that can fall in any window, for an index scan. */
export function scanRange(now: number): { from: number; to: number } {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return { from: today - 61 * DAY_MS, to: today + 61 * DAY_MS };
}
