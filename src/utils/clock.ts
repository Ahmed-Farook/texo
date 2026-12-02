import { supabase } from '../lib/supabase';

/**
 * Server-corrected clock.
 *
 * Sync decides which version of a note is newer by its `updatedAt`. If a device's clock is a few
 * minutes off, its edits would wrongly win or lose against other devices. We measure the offset to
 * the database clock (`server_time_ms()` RPC) and stamp edits with `serverNow()` instead of
 * `Date.now()`. Without the RPC (migration not applied yet) the offset stays 0 = old behaviour.
 */

const OFFSET_KEY = 'texo_server_clock_offset_v1';
const RECALIBRATE_MS = 10 * 60 * 1000;
const MAX_REASONABLE_OFFSET_MS = 7 * 24 * 60 * 60 * 1000;

let offsetMs = 0;
let lastCalibratedAt = 0;
let calibrating: Promise<void> | null = null;

try {
  if (typeof localStorage !== 'undefined') {
    const saved = Number(localStorage.getItem(OFFSET_KEY));
    if (Number.isFinite(saved) && Math.abs(saved) < MAX_REASONABLE_OFFSET_MS) offsetMs = saved;
  }
} catch (_) {}

export function serverNow(): number {
  return Math.round(Date.now() + offsetMs);
}

export function getServerClockOffset(): number {
  return offsetMs;
}

export async function calibrateServerClock(force = false): Promise<void> {
  if (!force && Date.now() - lastCalibratedAt < RECALIBRATE_MS) return;
  if (calibrating) return calibrating;
  calibrating = (async () => {
    try {
      const t0 = Date.now();
      const { data, error } = await supabase.rpc('server_time_ms');
      const t1 = Date.now();
      lastCalibratedAt = t1;
      const server = Number(data);
      if (error || !Number.isFinite(server) || server <= 0) return;
      // Ignore measurements taken over a very slow round trip (too imprecise)
      if (t1 - t0 > 5000) return;
      const measured = server - (t0 + t1) / 2;
      if (Math.abs(measured) >= MAX_REASONABLE_OFFSET_MS) return;
      // Small differences are just network jitter
      offsetMs = Math.abs(measured) < 250 ? 0 : measured;
      try {
        localStorage.setItem(OFFSET_KEY, String(Math.round(offsetMs)));
      } catch (_) {}
    } catch (_) {
    } finally {
      calibrating = null;
    }
  })();
  return calibrating;
}
