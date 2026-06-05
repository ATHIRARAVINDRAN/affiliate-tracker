/**
 * @athira/affiliate-tracker
 * -------------------------------------------------------------------------
 * One place to track affiliate clicks (and any custom event) across every
 * site. Sends to GA4 (Measurement Protocol) and, optionally, to your own
 * centralized dashboard collector — server-side, fire-and-forget.
 *
 *   • Instant: sends in the background; never delays your 302 redirect.
 *   • SAFE: every call is fully guarded — if GA4, the collector, the network,
 *     or even bad input fails, it CANNOT throw and CANNOT break the redirect.
 *   • Attributed: reads the visitor's `_ga` cookie so events join their GA
 *     session (acquisition source/medium auto-attaches).
 *   • Runtime-agnostic: Node (detached) or Cloudflare/Workers (pass waitUntil).
 *
 * Usage:
 *   const tracker = createTracker({ measurementId, apiSecret, site,
 *                                   collectorUrl, ingestToken });
 *   tracker.trackClick({ provider, productId, destinationUrl, request, requestUrl }, waitUntil);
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
function gaClientId(cookies) {
  const ga = cookies['_ga'];
  if (!ga) return null;
  const m = ga.match(/^GA\d\.\d\.(\d+\.\d+)$/);
  return m ? m[1] : null;
}
function gaSessionId(cookies) {
  const key = Object.keys(cookies).find((k) => k.startsWith('_ga_'));
  if (!key) return null;
  return cookies[key].split('.')[2] || null;
}
function randomId() {
  try {
    if (globalThis.crypto && globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  } catch {}
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
/** fetch that can never throw synchronously or reject. */
function safeFetch(url, opts, waitUntil) {
  try {
    const p = fetch(url, opts).catch(() => {});
    if (typeof waitUntil === 'function') { try { waitUntil(p); } catch {} }
  } catch { /* swallow — analytics must never break the caller */ }
}

/**
 * Create a tracker bound to one GA4 property / site.
 * @param {{ measurementId?: string, apiSecret?: string, site: string,
 *           collectorUrl?: string, ingestToken?: string }} config
 */
export function createTracker(config) {
  const cfg = config || {};
  const ga4On = Boolean(cfg.measurementId && cfg.apiSecret);
  const collectorOn = Boolean(cfg.collectorUrl);

  function trackEvent(name, request, params, waitUntil) {
    // Everything below is wrapped: a failure returns safe ids, never throws.
    let clientId = `${Math.floor(Math.random() * 1e10)}.${Math.floor(Date.now() / 1000)}`;
    const clickId = randomId();
    try {
      const cookies = parseCookies(request && request.headers ? request.headers.get('cookie') : null);
      clientId = gaClientId(cookies) || clientId;
      const sessionId = gaSessionId(cookies);

      const payloadParams = Object.assign(
        { site: cfg.site, engagement_time_msec: 1, click_id: clickId },
        sessionId ? { session_id: sessionId } : {},
        params || {},
      );

      // Sink 1 — GA4 Measurement Protocol
      if (ga4On) {
        const body = JSON.stringify({ client_id: clientId, events: [{ name, params: payloadParams }] });
        const url = `${MP_ENDPOINT}?measurement_id=${encodeURIComponent(cfg.measurementId)}&api_secret=${encodeURIComponent(cfg.apiSecret)}`;
        safeFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }, waitUntil);
      }

      // Sink 2 — your centralized dashboard collector (optional)
      if (collectorOn) {
        const headers = { 'content-type': 'application/json' };
        if (cfg.ingestToken) headers['x-ingest-token'] = cfg.ingestToken;
        safeFetch(cfg.collectorUrl, { method: 'POST', headers, body: JSON.stringify(Object.assign({ event: name }, payloadParams)), keepalive: true }, waitUntil);
      }
    } catch { /* never let tracking break the redirect */ }
    return { clickId, clientId };
  }

  function trackClick(input, waitUntil) {
    try {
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
    } catch {
      return { clickId: randomId(), clientId: '' };
    }
  }

  return { trackEvent, trackClick, enabled: ga4On || collectorOn };
}
