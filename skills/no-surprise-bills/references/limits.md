# Where to set spending limits

Menu names change; if one has moved, search the provider's settings for "budget", "spending limit" or "usage".
The person makes these changes themselves; these are the steps to give them.

## GitHub (personal account)

1. Sign in as the account that owns the repos (not a work account).
2. Profile picture → **Settings** → **Billing and licensing** → **Budgets and alerts**.
3. **New budget** → product **Actions** → amount **$0** → tick **Stop usage when budget limit is reached** → create.
4. Repeat for **Codespaces** and **Packages** (and **Git LFS** if listed).
5. Under **Payment information**, check what card is on file. Without a payment method, paid usage can't start at all.

Free monthly Actions minutes keep working with a $0 budget; only paid minutes are blocked.

## GitHub (organization)

Same steps in the organization: **Your organizations** → the org → **Settings** → **Billing and licensing** →
**Budgets and alerts**. Org budgets are separate from personal ones.

Also worth knowing: **Settings → Actions → General** in a repo or org can turn Actions off entirely
("Disable actions"), which is the strongest stop for repos that never need CI.

## Cloudflare

1. Dashboard → **Workers & Pages** → **Plans** shows Free or Paid.
   - Free: requests over the daily limit fail; there's no overage bill.
   - Paid: a monthly base fee plus usage above the included amounts.
2. **Notifications** (account home → Notifications) → add usage-based billing alerts where offered.
3. For each Worker with a cron trigger or an AI / Browser Rendering binding, check **Metrics** for how often it runs.
4. Workers Builds (Git builds) have an included monthly build-minute allowance; heavy agent pushing to a connected
   branch uses it up. Deploying with Wrangler from the machine avoids that.

## Vercel

Steps for Spend Management, retention, builds and AI Gateway are in `vercel.md`, with what each meter counts.

## AI providers

- **Anthropic Console:** Settings → Limits (monthly spend limit) and Billing (turn off auto-reload).
- **OpenAI Platform:** Settings → Limits (usage limits per month), and Billing → prepaid credits without auto-recharge.
- **Others** (Replicate, Fal, ElevenLabs, Google AI Studio): look for usage limits or prepaid credits; prefer prepaid.

Keep keys server-side, behind sign-in or rate limits, never in client code or a public repo.
