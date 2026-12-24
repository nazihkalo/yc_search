// Per-visitor limit for the corrections form, in this process's memory: addresses are never written anywhere.
// A visitor can fake an address, so the daily total in lib/stack/corrections.ts is the real ceiling.
const HOUR = 3_600_000;
const PER_HOUR = 10;
const MAX_VISITORS = 5_000;
const sent = new Map<string, number[]>();

export function allow(visitor: string, now = Date.now()) {
  const recent = (sent.get(visitor) ?? []).filter((time) => now - time < HOUR);
  if (recent.length >= PER_HOUR) return false;
  sent.delete(visitor);
  sent.set(visitor, [...recent, now]);
  if (sent.size > MAX_VISITORS) sent.delete(sent.keys().next().value!);
  return true;
}
