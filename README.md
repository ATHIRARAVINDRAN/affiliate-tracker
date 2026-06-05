# @athira/affiliate-tracker

One place to track affiliate clicks (and any custom event) across **all** your
sites, using **GA4 Measurement Protocol** — server-side, fire-and-forget.

- **Instant** — sends in the background; never delays your `302` redirect.
- **No JS / no interstitial** — works even if the visitor blocks JavaScript.
- **Attributed** — reads the visitor's `_ga` cookie so the event joins their GA
  session → GA4 acquisition (source / medium / campaign) auto-attaches. You see
  *which* affiliate link AND *where the user came from*, correlated by time.
- **Runtime-agnostic** — Node (detached) or Cloudflare/Workers (pass `waitUntil`).
- **One source of truth** — change the event schema here, every site gets it on
  the next `npm update` + deploy.

## Install

```bash
npm i github:ATHIRARAVINDRAN/affiliate-tracker        # all sites pin the same source
# later, to pull changes: npm update @athira/affiliate-tracker && redeploy
```

## GA4 setup (once per property)

Admin → Data streams → *(your web stream)* → **Measurement Protocol API secrets**
→ **Create** → copy the secret → expose it to the server as `GA4_API_SECRET`.

## Use it (any redirect handler)

```ts
import { createTracker } from '@athira/affiliate-tracker';

const tracker = createTracker({
  measurementId: siteConfig.analytics.ga4Id,        // G-XXXXXXX
  apiSecret: import.meta.env.GA4_API_SECRET,         // server env
  site: 'amsterdamairportto.city',
});

// In the GET handler — Node:
tracker.trackClick({ provider, productId, destinationUrl, request, requestUrl: url });

// Cloudflare/Workers — pass waitUntil so the background fetch survives:
tracker.trackClick({ provider, productId, destinationUrl, request, requestUrl: url },
  locals.runtime.ctx.waitUntil.bind(locals.runtime.ctx));

return new Response(null, { status: 302, headers: { Location: destinationUrl } });
```

Need a custom event later? `tracker.trackEvent('newsletter_signup', request, { plan: 'pro' })`.
Add new params/events **here once** and every site inherits them.

## Versioning

Installed via `github:` (no semver). Pin a commit for stability
(`github:ATHIRARAVINDRAN/affiliate-tracker#<sha>`) or run `npm publish` to a
registry later for proper semver if you want stricter control.
