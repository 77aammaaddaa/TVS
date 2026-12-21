import Big from 'big.js';

/**
 * Decimal Money & Financial Math Helpers (EcoFin Pro Invariant #2)
 * Never use native JS floating-point arithmetic for ledger balances, valuations, or allocations.
 */
export function D(val: number | string | Big | null | undefined): Big {
  if (val === null || val === undefined || val === '') return new Big(0);
  if (val instanceof Big) return val;
  const num = typeof val === 'number' ? (Number.isFinite(val) ? val : 0) : Number(val);
  if (!Number.isFinite(num)) return new Big(0);
  return new Big(String(val));
}

export function dAdd(a: number | string | Big, b: number | string | Big): number {
  return Number(D(a).plus(D(b)).toFixed(4));
}

export function dSub(a: number | string | Big, b: number | string | Big): number {
  return Number(D(a).minus(D(b)).toFixed(4));
}

export function dMul(a: number | string | Big, b: number | string | Big): number {
  return Number(D(a).times(D(b)).toFixed(6));
}

export function dDiv(a: number | string | Big, b: number | string | Big, fallback = 0): number {
  const denom = D(b);
  if (denom.eq(0)) return fallback;
  return Number(D(a).div(denom).toFixed(6));
}

export function round2(val: number | string | Big): number {
  return Number(D(val).round(2, Big.roundHalfUp).toFixed(2));
}

export function round4(val: number | string | Big): number {
  return Number(D(val).round(4, Big.roundHalfUp).toFixed(4));
}

export function round8(val: number | string | Big): number {
  return Number(D(val).round(8, Big.roundHalfUp).toFixed(8));
}

export function dSum(values: Array<number | string | Big | null | undefined>): number {
  let acc = new Big(0);
  for (const v of values) {
    acc = acc.plus(D(v));
  }
  return Number(acc.round(2, Big.roundHalfUp).toFixed(2));
}

export function dMax0(val: number | string | Big): number {
  const d = D(val);
  return d.gt(0) ? Number(d.round(2, Big.roundHalfUp).toFixed(2)) : 0;
}

export function mround(val: number, multiple: number): number {
  if (multiple <= 0) return round2(val);
  const ratio = D(val).div(D(multiple)).round(0, Big.roundHalfUp);
  return Number(ratio.times(D(multiple)).round(2, Big.roundHalfUp).toFixed(2));
}

export function daysBetween(laterIsoDate: string, earlierIsoDate: string): number {
  if (!laterIsoDate || !earlierIsoDate) return 0;
  const d1 = Date.parse(laterIsoDate.slice(0, 10) + 'T00:00:00Z');
  const d2 = Date.parse(earlierIsoDate.slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d1) || Number.isNaN(d2)) return 0;
  return Math.round((d1 - d2) / (1000 * 60 * 60 * 24));
}

export function addMonthsIso(isoDate: string, months: number): string {
  const base = new Date((isoDate.slice(0, 10) || '2026-01-01') + 'T00:00:00Z');
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() + months;
  const target = new Date(Date.UTC(y, m, 1));
  return target.toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = Date.parse(isoDate.slice(0, 10) + 'T00:00:00Z');
  return new Date(base + days * 86400_000).toISOString().slice(0, 10);
}

/** Same day-of-month N months later (Sheets EDATE), clamped to the month length. */
export function eDateIso(isoDate: string, months: number): string {
  const base = new Date(isoDate.slice(0, 10) + 'T00:00:00Z');
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(base.getUTCDate(), last))).toISOString().slice(0, 10);
}

/** Calendar date in Cairo (the sheet's TODAY()). */
export function todayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function endOfMonthIso(isoDate: string): string {
  const base = new Date((isoDate.slice(0, 10) || '2026-01-01') + 'T00:00:00Z');
  const end = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0));
  return end.toISOString().slice(0, 10);
}

export function startOfMonthIso(isoDate: string): string {
  return (isoDate.slice(0, 7) || '2026-01') + '-01';
}
