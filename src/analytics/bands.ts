export const TOTAL_PRICE_BANDS = [...priceBands(500, 5000), '5000+'];
export const UNIT_PRICE_BANDS = [...priceBands(10, 100), '100+'];
export const SCORE_BANDS = [...priceBands(10, 100), '100+'];
export const DISTANCE_BANDS = ['<=300', '<=500', '<=800', '<=1000', '>1000'] as const;
export const AREA_BANDS = ['<=20', '<=30', '<=40', '<=60', '<=80', '>80'] as const;
export const AGE_BANDS = ['<=5', '<=10', '<=20', '<=30', '>30'] as const;

function priceBands(step: number, ceiling: number): string[] {
  return Array.from({ length: ceiling / step }, (_, i) => `${i * step}-${(i + 1) * step}`);
}

function band(value: number | null, step: number, values: readonly string[]): string | undefined {
  if (value === null || !Number.isFinite(value) || value < 0) return undefined;
  return values[Math.min(Math.floor(value / step), values.length - 1)];
}

export function totalPriceBand(value: number | null): string | undefined {
  return band(value, 500, TOTAL_PRICE_BANDS);
}

export function unitPriceBand(value: number | null): string | undefined {
  return band(value, 10, UNIT_PRICE_BANDS);
}

export function scoreBand(value: number | null): string | undefined {
  return band(value, 10, SCORE_BANDS);
}

export function distanceBand(value: number | null): (typeof DISTANCE_BANDS)[number] | undefined {
  if (value === null || !Number.isFinite(value) || value < 0) return undefined;
  if (value <= 300) return '<=300';
  if (value <= 500) return '<=500';
  if (value <= 800) return '<=800';
  if (value <= 1000) return '<=1000';
  return '>1000';
}

export function areaBand(value: number | null): (typeof AREA_BANDS)[number] | undefined {
  if (value === null || !Number.isFinite(value) || value < 0) return undefined;
  if (value <= 20) return '<=20';
  if (value <= 30) return '<=30';
  if (value <= 40) return '<=40';
  if (value <= 60) return '<=60';
  if (value <= 80) return '<=80';
  return '>80';
}

export function ageBand(value: number | null): (typeof AGE_BANDS)[number] | undefined {
  if (value === null || !Number.isFinite(value) || value < 0) return undefined;
  if (value <= 5) return '<=5';
  if (value <= 10) return '<=10';
  if (value <= 20) return '<=20';
  if (value <= 30) return '<=30';
  return '>30';
}

export function sortedList(values: readonly string[]): string {
  return [...new Set(values)].sort().join(',');
}
