# MemberHub

Membership management for nonprofits and associations: members, tiers, dues, renewals, events, a member directory, communications and reports, plus AI helpers for renewal risk, outreach drafts, event picks and trend summaries.

Built with Next.js 16 (App Router), Clerk for sign-in, and Convex for the database and backend functions.

## Roles

- **Admin:** full access, manages roles, activation and org settings.
- **StaffMember:** runs members, dues, renewals, events, communications and tiers.
- **BoardMember:** member features plus board dashboard and aggregate reports.
- **Member:** directory, events, their own registrations, directory listing and notifications.

When staff add a member with their email, that person's first sign-in with the same verified email links to that record. Anyone else who signs up gets an Inactive Member account and sees a "Waiting for access" screen until an Admin activates them from their member page. Suspended and Expired members see the same screen.

## Local development

```bash
npm ci
cp .env.example .env.local   # fill in your dev Convex and Clerk values
npx convex dev               # pushes functions and keeps them in sync
npm run dev
```

## Production setup

1. **Clerk:** create a production instance on your own domain, add a JWT template named `convex`, and copy its issuer URL.
2. **Convex:** create a production deployment, then:
   ```bash
   npx convex env set CLERK_JWT_ISSUER_DOMAIN https://clerk.<your-domain> --prod
   npx convex env set OPENROUTER_API_KEY ... --prod
   npx convex env set OPENROUTER_MODEL ... --prod   # optional, overrides the default free model
   npx convex deploy
   ```
3. **Vercel:** set the variables in `.env.example` for Production, pointing at the production Convex URL and the `pk_live_`/`sk_live_` Clerk keys.
4. **First admin:** sign in once on the live site, then activate yourself from the CLI:
   ```bash
   npx convex run members:activateAdmin '{"email":"you@yourorg.org"}' --prod
   ```
   After that, manage everyone else from the app.

Sample data for a dev deployment: `npx convex run seed:seed`.
