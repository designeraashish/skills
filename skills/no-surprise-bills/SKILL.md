---
name: no-surprise-bills
description: Keep AI coding agents from running up surprise cloud bills or hitting hosting limits. Before adding CI, scheduled jobs or anything on metered computers (GitHub Actions, Dependabot, Codespaces, Cloudflare crons, Workers AI, Durable Objects, R2, Vercel crons, storage and add-ons, paid API calls in loops), stop and ask; build web apps that stay under Vercel's usage limits (Deployment Storage, CDN Requests, Fluid Active CPU, Fast Data Transfer, Image Optimization, ISR); audit a repo or GitHub account for what can bill today; and walk the person through hard spending limits (GitHub, Cloudflare, Vercel, AI keys). Use whenever someone worries about a runaway bill, asks to "apply limits", "cap spending", "check what can charge me" or "audit my repos for costs", shares a hosting usage screenshot, says a site is paused or near its limit, or builds or deploys an app on Vercel, and whenever a task would add a .github/workflows file, a cron, a CI pipeline or a usage-billed service, even if cost is never mentioned.
---

# No surprise bills

An agent that pushes often is harmless on its own. It gets expensive when every push or every minute starts metered work
somewhere else: a GitHub Actions run, a Cloudflare cron, a paid API call. Then nobody is watching the meter, and most
of these services default to **keep going and bill later** rather than stop.

This skill has three jobs: **don't add meters without asking**, **find the meters already there**, and **put a hard
cap on every account that can bill**.

## 1. Before adding anything that runs on its own

Ask first, in plain words, before you create or turn on any of these. Say what it would run, how often, and roughly
what it could cost:

- `.github/workflows/*.yml` (GitHub Actions), including ones a template, starter kit, `create-*` tool or another
  session added. Check `git status` / the diff for `.github/` before every commit and PR.
- `.github/dependabot.yml` with a schedule (it opens PRs, and each PR can start workflows).
- `.devcontainer/` meant for Codespaces, and Codespaces prebuilds.
- Cloudflare `triggers.crons` in `wrangler.toml` / `wrangler.jsonc`, especially one that calls an AI or paid API.
- Usage-billed Cloudflare bindings: `ai` (Workers AI), `browser` (Browser Rendering), `durable_objects`, `queues`,
  `r2_buckets`, `vectorize`, `hyperdrive`.
- On Vercel: `crons` in `vercel.json`, Blob or other storage, AI Gateway, analytics add-ons, faster build machines, a
  second region, or a paid plan.
- Code that calls a paid API (Anthropic, OpenAI, Replicate, Fal, ElevenLabs, Google) from a loop, a cron, a webhook or
  a page anyone can hit without signing in.
- Any "watch mode" agent loop that commits and pushes on its own.

If the person has a standing rule against these (check CLAUDE.md), it wins: don't add them at all without a yes.

If a build or check is needed, prefer running it locally (`npm run build`, `tsc`, `wrangler deploy` from the machine)
over adding CI.

### Building for Vercel

Hosting has limits even when nothing "bills". On the free plan, going over can take the site offline or block new
deployments; on Pro it keeps charging. So when a project deploys to Vercel, read `references/vercel.md` **before
writing code**, and follow its rules without being asked. The short version:

- **Push once, when the work is ready.** Every push can create a deployment, and every kept deployment takes storage.
- **Static first.** Cache pages for as long as the content allows; run code per visit only where it's needed.
- **Limit middleware** with a `matcher`, and don't poll from the browser every few seconds.
- **Keep big files out of the app**, and keep image sizes and qualities few.

If the simple way to build something would use a lot of one meter, say which one and suggest the cheaper way.

## 2. Audit what can bill today

Run the checker. It reads files and the GitHub API only; it changes nothing.

```bash
bash scripts/check-spend.sh path/to/repo [more/repos ...]      # local repos, Vercel limits included
bash scripts/check-spend.sh --github <user-or-org>             # every repo on a GitHub account
```

For a GitHub account the person uses through a second gh login, pass the token for that call only:
`GH_TOKEN=$(gh auth token -u <account>) bash scripts/check-spend.sh --github <account>`. Never switch the active gh
account to do this.

Report what it found in plain language: which repos have workflows, how many runs they've had, which Cloudflare
configs have crons or paid bindings, which files call paid APIs, and which Vercel meter each Vercel finding fills. "Nothing found" is a real answer; say it plainly.
The Vercel lines are hints read from code, not measured usage: check each file, and use the Usage page for real numbers.

The "calls a paid API" lines are a text match: open each file before reporting it, since docs, examples and prompt
text (a code sample on a docs page, say) match too. Durable Objects and R2 have free allowances; flag them as
"bills on a paid plan past the free amount", not as a problem.

The checker can't see billing settings (that needs the GitHub `user` scope and a dashboard login). Don't ask the
person to widen token scopes just for this; send them to the settings pages instead (step 3).

## 3. Put a hard cap on every account

Spending limits are account settings, so the person sets them; walk them through it with exact menu paths from
`references/limits.md`. The order that matters:

1. **GitHub:** Settings → Billing and licensing → Budgets and alerts. Budget for **Actions at $0** with **"Stop usage
   when budget limit is reached"** on. Free monthly minutes still work; it stops instead of charging. Same for
   Codespaces and Packages. For an organization, do it in the org's billing settings too.
2. **Cloudflare:** check which plan the account is on (Workers & Pages → Plans). Free stops at its limits; paid bills
   for overage. On paid, turn on usage notifications and look at any cron or AI binding the audit found.
3. **Vercel:** on Pro, Settings → Billing → **Spend Management**: a budget **with "Pause production deployments" on**,
   since a budget alone only sends warnings. On Hobby, don't upgrade; keep usage down instead. Steps, and what the
   pause doesn't stop, are in `references/vercel.md`.
4. **AI API keys:** set a monthly spend limit or prepaid credits only (no auto-reload) in each provider's console, and
   keep keys out of anything a visitor can call without signing in.

## 4. Check live usage against the limits

The checker reads configuration, not meters: it says what *can* bill, not what has. To see real usage:

- **GitHub:** Settings → Billing and licensing → **Usage** (minutes, storage, Codespaces this month) and
  **Budgets and alerts** (what's capped). With a token that has the `user` scope,
  `gh api users/<user>/settings/billing/usage` returns the same numbers; don't widen scopes just for this.
- **Cloudflare:** Wrangler's login can't read billing or analytics. Open the dashboard in the browser (the person signs
  in themselves): **Manage account → Billing → Subscriptions** shows Free or Paid, and **Workers & Pages** →
  overview shows today's requests against the daily free limit (100,000 on Free). R2 and Durable Objects usage are under
  their own pages. Read the numbers; change nothing.
- **Cloudflare, what to read:** the Workers & Pages page's Usage panel (switch "Today" to "This month") gives
  requests, CPU time and Workers build minutes; Workers plans says which plan is current. On **Free**, going over a
  Workers or Durable Objects limit gives visitors errors (CPU over 10 ms a request shows as Error 1102), not a bill, so
  it's a reliability check, not a money one. **R2 is the exception:** it bills past its free 10 GB and free operations
  even on a Free account. `npx wrangler r2 bucket list` then `npx wrangler r2 bucket info <name>` gives each bucket's
  size with the normal Wrangler login.
- **Vercel:** Dashboard → team → **Usage** shows each meter against its limit. A screenshot of it is enough: list the
  meters highest first and give the fix for each one over 50%, from `references/vercel.md`. Deployment Storage doesn't
  clear with a new month, so treat it as urgent once it passes 70%.
- **AI providers:** each console's usage page, read-only.

Report each as "used / limit (plan)". Anything above about 70% of a free allowance, or any paid plan without an alert,
is worth saying out loud.

The lasting fix is alerts, not checking: a GitHub budget emails at 75%, 90% and 100%, and Cloudflare's billing
notifications email on usage, so the person hears about a spike without anyone running a check.

## 5. When you see it already happening

If an audit shows a workflow running hundreds of times or a cron calling a paid API every minute, tell the person
straight away with the numbers, and offer the fastest stop: disable the workflow
(`gh workflow disable <name> -R owner/repo`) or remove the cron. Both are reversible, but still ask first, since it
changes their repo or deploy. Then step 3.

Don't promise that a provider will refund or waive a charge, and don't give financial advice; point them to the
provider's billing support.
