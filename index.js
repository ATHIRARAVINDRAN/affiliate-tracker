/**
 * @athira/affiliate-tracker
 * -------------------------------------------------------------------------
 * One place to track affiliate clicks (and any custom event) across every
 * site, via GA4 Measurement Protocol — server-side, fire-and-forget.
 *
 *   • Instant: sends in the background, never delays your 302 redirect.
 *   • No JS / no interstitial needed (works even if the visitor blocks JS).
 *   • Ties the event to the visitor's GA session (reads the `_ga` cookie) so
 *     GA4 acquisition data (source / medium / campaign) auto-attaches — that's
 *     how you see which link was clicked AND where the user came from.
 *   • Runtime-agnostic: Node (detached) or Cloudflare/Workers (pass waitUntil).
 *
 * GA4 setup (once per property): Admin → Data streams → [stream] →
 * Measurement Protocol API secrets → Create → expose as env GA4_API_SECRET.
 *
 * Usage:
 *   import { createTracker } from '@athira/affiliate-tracker';
 *   const tracker = createTracker({ measurementId, apiSecret, site });
 *   const { clickId } = tracker.trackClick({ provider, productId, destinationUrl, request, requestUrl }, waitUntil);
 *   return new Response(null, { status: 302, headers: { Location: destinationUrl } });
 */

const MP_ENDPOINT = 'https://www.google-analytics.com/mp/collect';

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** GA4 client_id from `_ga` cookie (`GA1.1.<a>.<b>` → `<a>.<b>`). */
function gaClientId(cookies) {
  const ga = cookies['_ga'];
  if (!ga) return null;
  const m = ga.match(/^GA\d\.\d\.(\d+\.\d+)$/);
  return m ? m[1] : null;
}

/** Best-effort GA4 session_id from the stream cookie `_ga_XXXX` (`GS1.1.<sid>...`). */
function gaSessionId(cookies) {
  const key = Object.keys(cookies).find((k) => k.startsWith('_ga_'));
  if (!key) return null;
  const parts = cookies[key].split('.');
  return parts[2] || null;
}

function randomId() {
  return (
    (globalThis.crypto && globalThis.crypto.randomUUID && globalThis.crypto.randomUUID()) ||
    `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

/**
 * Create a tracker bound to one GA4 property / site.
 * @param {{ measurementId?: string, apiSecret?: string, site: string }} config
 */
export function createTracker(config) {
  const enabled = Boolean(config && config.measurementId && config.apiSecret);

  /**
   * Send any GA4 event. Never throws, never blocks.
   * @param {string} name  GA4 event name (a-z0-9_ , <=40 chars)
   * @param {Request} request  incoming request (for cookies/headers)
   * @param {Record<string, unknown>} params  event params
   * @param {(p: Promise<unknown>) => void} [waitUntil]  Cloudflare ctx.waitUntil
   * @returns {{ clickId: string, clientId: string }}
   */
  function trackEvent(name, request, params, waitUntil) {
    const cookies = parseCookies(request && request.headers ? request.headers.get('cookie') : null);
    const clientId = gaClientId(cookies) || `${Math.floor(Math.random() * 1e10)}.${Math.floor(Date.now() / 1000)}`;
    const sessionId = gaSessionId(cookies);
    const clickId = randomId();
    if (!enabled) return { clickId, clientId };

    const payloadParams = Object.assign(
      { site: config.site, engagement_time_msec: 1 },
      sessionId ? { session_id: sessionId } : {},
      params || {},
    );

    const body = JSON.stringify({ client_id: clientId, events: [{ name, params: payloadParams }] });
    const url = `${MP_ENDPOINT}?measurement_id=${encodeURIComponent(config.measurementId)}&api_secret=${encodeURIComponent(config.apiSecret)}`;
    const send = fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
    if (typeof waitUntil === 'function') waitUntil(send);
    return { clickId, clientId };
  }

  /**
   * Track an outbound affiliate click. Captures provider/product, link, source
   * page, utm/ad-click ids, and edge geo — the full picture for one event.
   * @param {{ provider: string, productId: string, destinationUrl: string,
   *           request: Request, requestUrl: URL, value?: number, currency?: string }} input
   * @param {(p: Promise<unknown>) => void} [waitUntil]
   */
  function trackClick(input, waitUntil) {
    const h = input.request.headers;
    const qp = input.requestUrl ? input.requestUrl.searchParams : new URLSearchParams();
    let linkDomain = '';
    try { linkDomain = new URL(input.destinationUrl).hostname; } catch {}

    const params = {
      affiliate_provider: input.provider,
      affiliate_product: input.productId,
      link_url: input.destinationUrl,
      link_domain: linkDomain,
      source_page: h.get('referer') || '',
      campaign: qp.get('utm_campaign') || input.productId,
      source: qp.get('utm_source') || '',
      medium: qp.get('utm_medium') || 'affiliate',
      gclid: qp.get('gclid') || '',
      fbclid: qp.get('fbclid') || '',
      geo_country: h.get('cf-ipcountry') || h.get('x-vercel-ip-country') || '',
    };
    if (typeof input.value === 'number') params.value = input.value;
    if (input.currency) params.currency = input.currency;

    return trackEvent('affiliate_click', input.request, params, waitUntil);
  }

  return { trackEvent, trackClick, enabled };
}
