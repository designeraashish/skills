# Vercel: stay under every meter

Read this when a project deploys to Vercel, or when someone shares a Vercel Usage screenshot. Checked against Vercel's
docs in December 2026. Amounts change, so **the numbers on the person's own Usage page win** over the ones here.

## What happens at the limit

- **Hobby (free):** no overage bill is described, but things stop. Going over on functions (Active CPU, memory,
  invocations) pauses production: visitors get a 503 `DEPLOYMENT_PAUSED`, and it doesn't resume on its own. Over on
  Deployment Storage can block new deployments. Over on images, only new optimizations fail. For the other meters
  Vercel's docs don't say exactly; treat them as "the feature stops, often for 30 days".
- **Pro:** includes a monthly usage credit, then **keeps going and bills on demand**.

## The meters, what fills them, and what to do

"Free" is the Hobby allowance. The ones marked * come from a real Usage page, not from the docs.

| Meter | Free | What fills it | Keep it down |
|---|---|---|---|
| Deployment Storage | 10 GB | Build output and static files of **every kept deployment**, previews included, visited or not | Fewer deployments, shorter retention, big media out of the repo |
| Functions Storage | 10 GB* | Function bundles of every kept deployment, once **per region** | One region, smaller bundles, same retention fix |
| CDN Requests | 1M | Every request, cached or not: pages, images, scripts, prefetches, polling, bots | Less polling, fewer prefetches, bot rules |
| Fast Data Transfer | 100 GB | Bytes sent to visitors | Compress images and video, host big media elsewhere, smaller scripts |
| Fluid Active CPU | 4 h | Time code actually runs in functions and middleware (waiting doesn't count) | Static pages, caching, middleware only where needed |
| CDN Request CPU Duration | 1 h* | Routing work over 10 ms per request | Fewer redirects and rewrites, simpler patterns |
| Fast Origin Transfer | 10 GB | Bytes between the CDN and functions, middleware, Blob or cached data | Cache responses, send smaller ones, don't pass files through functions |
| Image Optimization - Transformations | 5K | Each new size, quality or format of an image, and each refresh after its cache expires | Fewer sizes, one quality, long cache, no changing query strings |
| ISR Writes | 200K* | Pages regenerated and saved, in 8 KB units | Longer `revalidate`, or refresh on demand only |
| ISR Reads | 1M* | Saved pages read back, in 8 KB units (CDN cache hits are free) | Smaller pages, fewer cache clears |

## Rules while building

**Deployments (the meter agents fill fastest).** Each push to a connected branch can make a new deployment, and each
one is stored.
- Test on the person's machine and push once when the work is ready, not after every small edit.
- Offer to stop automatic deployments from working branches in `vercel.json`:
  `"git": { "deploymentEnabled": { "main": true, "claude/*": false } }`. `false` on its own turns them all off.
- Keep video, archives, datasets and other large files out of `public/` and the build output.
- Never make a whole repo folder the output directory.
- Don't run a second region without asking; it stores and bills functions again there.

**Pages and functions.**
- Make a page static unless it truly changes per visitor. Ask before adding `force-dynamic`, `revalidate = 0` or
  `cache: 'no-store'` to a public page.
- Set `revalidate` as long as the content allows (an hour or a day, not seconds).
- Always give `middleware.ts` / `proxy.ts` a `matcher`. Without one it runs on every request, static files included.
- Add cache headers to public API responses.

**Browser.**
- No polling every few seconds. Refresh on an action or a long interval, and stop when the tab is hidden.
- Use `prefetch={false}` on long lists of links and on rarely opened pages.

**Images.**
- Short `deviceSizes` and `imageSizes` lists, one quality, one format, and a long `minimumCacheTTL`.
- No timestamps or random values in image addresses: each one counts as a new image.
- List exact hosts in `remotePatterns`, never `**`, or anyone can spend the allowance.
- Skip optimization for small icons and SVGs.

**Ask first** before adding: `crons` / schedules (Pro allows every minute), Blob or other storage, AI Gateway, Workflow,
Sandbox, Web Analytics, Speed Insights, Observability Plus, faster build machines, a second region, or a paid plan.

## Read the Usage page

Dashboard → pick the team → **Usage** in the sidebar (each project has its own Usage page too). With the Vercel CLI
signed in, `vercel billing usage --since 30d --group-by project` shows which project is using it. Only read;
`vercel billing budgets set` and `vercel ai-gateway budgets set` change settings.

Report every meter as "used / limit (percent)", highest first, then:

- **under 50%**: fine, one line for all of them.
- **50–70%**: say what fills it, and suggest the fix.
- **over 70%**: say so first, and offer the fix now.
- **over 90%**: don't push or deploy again until it's dealt with, unless the person says to.

Compare with the time, too: 60% used after 10 days will go over within the 30.

## Free up Deployment Storage

It counts what's kept, so it doesn't clear by waiting for a new month. In this order:

1. **Shorten retention.** Team **Settings → Build and Deployment → Deployment Retention Policy** (each project has the
   same setting). Hobby starts at 30 days for everything. Suggest the shortest for canceled, errored and preview
   deployments, and longer for production so rollbacks still work. Vercel always keeps the latest few deployments and
   whatever the live domain uses. Existing deployments can take a while to be picked up.
   Retention never removes everything old: on Hobby each project keeps its 3 newest deployments and its 3 newest ready
   production ones (Pro: 10 and 20), plus anything with a live or custom address. With heavy media and several projects,
   those kept copies alone can fill 10 GB, so also delete by hand (ask first, show the list) and shrink the media.
   Look for the same commit deployed twice, once by Git and once by the CLI: keep one route.
2. **Delete old previews.** Project → **Deployments** → ⋯ → **Delete**. Start with the project using the most. They stop
   counting once deleted, though the total on the page falls more slowly.
3. **Make each deployment smaller**, or the space fills again. A deployment's **Resources** view lists files by size.

Deleting is the person's call. List what would go and wait for a yes; never delete the one the live domain uses.
Recovery (**Settings → Security → Recently Deleted**) is limited, and can be as short as a day. **Never run
`vercel remove <project>` without `--safe`: it deletes the whole project.**

## Put a cap on it

**Hobby:** staying on it is the cap. Never upgrade, start a trial or add a card for someone. The "Upgrade" button on
the Usage page is a sales offer, not a fix; try the fixes above first.

**Pro:** a budget only sends warnings (50%, 75%, 100%) unless pausing is switched on.
1. Team **Settings → Billing → Spend Management → Add Budget**, and set an amount. New teams may start at $200.
2. Turn on **Pause production deployments**. Say what it means first: at the limit, every project under that budget
   shows visitors a 503 until someone resumes each one by hand.
3. Know what gets past it: spending is checked every few minutes, so it can overshoot. Storage, existing preview
   deployments, seats, marketplace add-ons and AI Gateway aren't stopped.
4. **AI Gateway** has its own cap: AI Gateway → **Budgets** → Add budget. It rejects requests at the limit. Leave auto
   top-up off.
5. **Builds** bill by the minute. Project **Settings → Build and Deployment**: "Run up to one build per branch", and
   the smallest build machine that works.

**Bots**, on any plan: project **Firewall** → Bot Protection and AI Bots rules. Blocked requests don't count toward CDN
Requests or Fast Data Transfer. Blocking AI bots can also stop the site from being cited in AI answers, so ask first.
Attack Mode is for an actual attack.
