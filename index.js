/**
 * @athira/affiliate-tracker
 * -------------------------------------------------------------------------
 * One place to track affiliate clicks (and any custom event) across every
 * site. Sends to GA4 (Measurement Protocol) and, optionally, to your own
 * centralized dashboard collector — server-side, fire-and-forget.
 *
 *   • Instant + SAFE: fire-and-forget; fully guarded — can never delay or
 *     break the redirect (GA4/collector/network/bad-input all swallowed).
 *   • Rich context: provider, product, link, source page, full UTM + ad ids,
 *     device / browser / OS, language, geo, visitor + session id.
 *   • Runtime-agnostic: Node (detached) or Cloudflare/Workers (pass waitUntil).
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
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); } catch {}
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
/** Lightweight, dependency-free User-Agent classification. */
export function parseUA(ua) {
  ua = ua || '';
  const device = /iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua) ? 'tablet'
    : /Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua) ? 'mobile'
    : ua ? 'desktop' : 'unknown';
  let browser = 'Other';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser/.test(ua)) browser = 'Samsung Internet';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Version\/.*Safari/.test(ua)) browser = 'Safari';
  else if (/bot|crawl|spider|slurp|bingpreview/i.test(ua)) browser = 'Bot';
  let os = 'Other';
  if (/Windows NT/.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Mac OS X/.test(ua)) os = 'macOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Linux/.test(ua)) os = 'Linux';
  const bot = /bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless/i.test(ua);
  return { device, browser, os, bot };
}
function safeFetch(url, opts, waitUntil) {
  try {
    const p = fetch(url, opts).catch(() => {});
    if (typeof waitUntil === 'function') { try { waitUntil(p); } catch {} }
  } catch {}
}

/**
 * @param {{ measurementId?: string, apiSecret?: string, site: string,
 *           collectorUrl?: string, ingestToken?: string }} config
 */
export function createTracker(config) {
  const cfg = config || {};
  const ga4On = Boolean(cfg.measurementId && cfg.apiSecret);
  const collectorOn = Boolean(cfg.collectorUrl);

  function trackEvent(name, request, params, waitUntil) {
    let clientId = `${Math.floor(Math.random() * 1e10)}.${Math.floor(Date.now() / 1000)}`;
    const clickId = randomId();
    try {
      const h = request?.headers;
      const cookies = parseCookies(h ? h.get('cookie') : null);
      clientId = gaClientId(cookies) || clientId;
      const sessionId = gaSessionId(cookies);
      const ua = h ? (h.get('user-agent') || '') : '';
      const { device, browser, os, bot } = parseUA(ua);
      const lang = (h ? (h.get('accept-language') || '') : '').split(',')[0].trim();

      const enriched = {
        site: cfg.site,
        engagement_time_msec: 1,
        click_id: clickId,
        visitor_id: clientId,
        device, browser, os, language: lang,
        is_bot: bot ? 1 : 0,
        user_agent: ua.slice(0, 256),
      };
      const payloadParams = Object.assign(enriched, sessionId ? { session_id: sessionId } : {}, params || {});

      if (ga4On) {
        // GA4 caps params; send the analytics-relevant subset (skip raw UA).
        const { user_agent, ...ga } = payloadParams;
        const body = JSON.stringify({ client_id: clientId, events: [{ name, params: ga }] });
        const url = `${MP_ENDPOINT}?measurement_id=${encodeURIComponent(cfg.measurementId)}&api_secret=${encodeURIComponent(cfg.apiSecret)}`;
        safeFetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }, waitUntil);
      }
      if (collectorOn) {
        const headers = { 'content-type': 'application/json' };
        if (cfg.ingestToken) headers['x-ingest-token'] = cfg.ingestToken;
        safeFetch(cfg.collectorUrl, { method: 'POST', headers, body: JSON.stringify(Object.assign({ event: name }, payloadParams)), keepalive: true }, waitUntil);
      }
    } catch {}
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
        term: qp.get('utm_term') || '',
        content: qp.get('utm_content') || '',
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
