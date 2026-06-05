export interface TrackerConfig {
  /** GA4 Measurement ID, e.g. "G-E10TK9DR98". */
  measurementId?: string;
  /** GA4 Measurement Protocol API secret (server-only env var). */
  apiSecret?: string;
  /** Site identifier so multiple sites land in one place, e.g. "amsterdamairportto.city". */
  site: string;
  /** Optional: your centralized dashboard collector endpoint, e.g. "https://dash.example/collect". */
  collectorUrl?: string;
  /** Optional: shared ingest token sent as x-ingest-token to the collector. */
  ingestToken?: string;
}

export interface ClickInput {
  provider: string;
  productId: string;
  destinationUrl: string;
  request: Request;
  requestUrl: URL;
  value?: number;
  currency?: string;
}

export interface TrackResult {
  clickId: string;
  clientId: string;
}

export type WaitUntil = (p: Promise<unknown>) => void;

export interface Tracker {
  /** Send any GA4 event (server-side, fire-and-forget). */
  trackEvent(
    name: string,
    request: Request,
    params?: Record<string, unknown>,
    waitUntil?: WaitUntil,
  ): TrackResult;
  /** Track an outbound affiliate click with full context. */
  trackClick(input: ClickInput, waitUntil?: WaitUntil): TrackResult;
  /** Whether GA config is present (false → calls are safe no-ops). */
  enabled: boolean;
}

/** Create a tracker bound to one GA4 property / site. */
export function createTracker(config: TrackerConfig): Tracker;

export function parseUA(ua: string): { device: string; browser: string; os: string; bot: boolean };
