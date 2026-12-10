// Shared email layer.
//
// Mutations call `enqueueEmail`, which records the message in the `outbox`
// table and schedules `emails.send`. Sending happens in that action, never in
// the mutation, so a slow or failing provider can't block or roll back the
// work that triggered it. With RESEND_API_KEY and EMAIL_FROM set in the Convex
// environment the action posts to Resend; without them it marks the message
// "logged" so staff can still read it on the Outbox page.

import { MutationCtx } from "../_generated/server";
import { Doc, Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";

export type EmailKind = Doc<"outbox">["kind"];

export function siteUrl(): string {
  const raw = process.env.SITE_URL ?? "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escape a paragraph of plain text and turn bare http(s) links into anchors. */
function paragraphHtml(text: string): string {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = m[0].replace(/[.,;:!?)]+$/, "");
    const start = m.index ?? 0;
    out += escapeHtml(text.slice(last, start));
    out += `<a href="${escapeHtml(url)}" style="color:#b7791f">${escapeHtml(url)}</a>`;
    last = start + url.length;
  }
  out += escapeHtml(text.slice(last));
  return out.replace(/\n/g, "<br>");
}

export type EmailBody = {
  preheader: string;
  heading?: string;
  /** Plain text. Blank lines separate paragraphs. */
  body: string;
  details?: { label: string; value: string }[];
  cta?: { label: string; url: string };
  footer?: string;
  footerLink?: { label: string; url: string };
  orgName: string;
};

// Every value passed in is plain text; this function escapes it all.
export function renderEmail(email: EmailBody): { html: string; text: string } {
  const e = escapeHtml;
  const paragraphs = email.body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151">${paragraphHtml(p)}</p>`)
    .join("");
  const detailRows = (email.details ?? [])
    .map(
      (d) =>
        `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:120px;vertical-align:top">${e(d.label)}</td>` +
        `<td style="padding:6px 0;color:#111827;font-size:14px;font-weight:600">${e(d.value)}</td></tr>`
    )
    .join("");
  const cta = email.cta
    ? `<p style="margin:24px 0 8px"><a href="${e(email.cta.url)}" style="display:inline-block;background:#b7791f;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:10px">${e(email.cta.label)}</a></p>`
    : "";
  const footerLink = email.footerLink
    ? ` <a href="${e(email.footerLink.url)}" style="color:#9ca3af">${e(email.footerLink.label)}</a>`
    : "";

  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${e(email.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;padding:32px">
<tr><td>
<p style="margin:0 0 20px;font-size:13px;font-weight:600;color:#b7791f;letter-spacing:.04em;text-transform:uppercase">${e(email.orgName)}</p>
${email.heading ? `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#111827">${e(email.heading)}</h1>` : ""}
${paragraphs}
${detailRows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #eee;border-bottom:1px solid #eee;padding:8px 0;margin:8px 0">${detailRows}</table>` : ""}
${cta}
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#9ca3af;max-width:560px">${email.footer ? e(email.footer) : `Sent by ${e(email.orgName)}.`}${footerLink}</p>
</td></tr></table></body></html>`;

  const text = [
    ...(email.heading ? [email.heading, ""] : []),
    email.body.trim(),
    ...((email.details ?? []).length ? ["", ...(email.details ?? []).map((d) => `${d.label}: ${d.value}`)] : []),
    ...(email.cta ? ["", `${email.cta.label}: ${email.cta.url}`] : []),
    "",
    "--",
    email.footer ?? `Sent by ${email.orgName}.`,
    ...(email.footerLink ? [`${email.footerLink.label}: ${email.footerLink.url}`] : []),
  ].join("\n");

  return { html, text };
}

export async function enqueueEmail(
  ctx: MutationCtx,
  message: { kind: EmailKind; to: string; subject: string; html: string; text: string; memberId?: Id<"members"> }
): Promise<Id<"outbox">> {
  const id = await ctx.db.insert("outbox", { ...message, status: "queued", attempts: 0 });
  await ctx.scheduler.runAfter(0, internal.emails.send, { id });
  return id;
}

// Members' private page links, as they appear in email bodies.
const PRIVATE_LINK = /\/(m|renew)\/[0-9a-f]{64}/g;

/** Hide private member links before email text is shown to staff or stored elsewhere. */
export function redactPrivateLinks(s: string): string {
  return s.replace(PRIVATE_LINK, "/$1/[private-link]");
}

/**
 * Record an automated email on the member's communication history. staffId is
 * required by the schema: it is the staff member who triggered the email, or
 * the member's own id for the daily job and the public forms.
 */
export async function logAutomatedEmail(
  ctx: MutationCtx,
  args: { memberId: Id<"members">; subject: string; text: string; staffId?: Id<"members"> }
): Promise<void> {
  const now = Date.now();
  await ctx.db.insert("communicationLogs", {
    memberId: args.memberId,
    staffId: args.staffId ?? args.memberId,
    type: "Email",
    subject: args.subject.slice(0, 300),
    // The log is read by staff and by the AI features, so private links are hidden.
    content: redactPrivateLinks(args.text).slice(0, 4000),
    direction: "Outbound",
    communicationDate: now,
    createdAt: now,
    automated: true,
  });
}
