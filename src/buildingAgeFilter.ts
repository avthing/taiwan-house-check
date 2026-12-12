export type AgeRange = { ageMin: number | null; ageMax: number | null };

export type AgeSelection = AgeRange & {
  /** 手填範圍剛好等於快選時，仍保持未選取。 */
  ageRangeCustom?: boolean;
};

export type BuildingAgeCriteria = AgeRange & { post921: boolean; newSeismic: boolean };

type BuildingAgeData = {
  builtYearMonth?: string | null;
  ageYears?: number | null;
  transactions?: readonly { date: string }[];
  latestAny?: { date: string } | null;
  latest?: { date: string } | null;
};

export const DEFAULT_AGE_RANGE: AgeRange = { ageMin: null, ageMax: null };
export const MAX_AGE_BOUND = 60;

export const AGE_PRESETS = [
  { label: '新成屋 5 年內', ageMin: null, ageMax: 5 },
  { label: '10 年內', ageMin: null, ageMax: 10 },
  { label: '20 年內', ageMin: null, ageMax: 20 },
  { label: '30 年以上', ageMin: 30, ageMax: null },
] as const;

export const SEISMIC_OPTIONS = [
  {
    key: 'post921',
    label: '921 後完工',
    description: '蓋好的時間在 1999 年 9 月 921 大地震之後。',
  },
  {
    key: 'newSeismic',
    label: '新耐震規範世代（推估）',
    description: '2003 年以後蓋好的房子，建造時很可能已經照 921 之後修正的新耐震規定。這是用完工年推估的，不是法律認定，也不代表一定比較安全。',
  },
] as const;

const POST_921 = 8810;
const NEW_SEISMIC_GENERATION = 9201;

function readCompletion(value: string | null | undefined): { year: number; month: number | null } | null {
  if (!value || !/^\d{3,5}$/.test(value)) return null;
  const year = Number(value.length === 3 ? value : value.slice(0, -2));
  const month = value.length === 3 ? null : Number(value.slice(-2));
  if (year === 0 || (month !== null && (month < 1 || month > 12))) return null;
  return { year, month };
}

function completedSince(value: string | null | undefined, cutoff: number): boolean {
  const completion = readCompletion(value);
  return completion !== null && completion.month !== null && completion.year * 100 + completion.month >= cutoff;
}

/** 舊匯出保留原有的寬鬆字串解析，正式篩選使用可驗證的完工年月。 */
export function isPost921Built(value: string | null | undefined): boolean {
  const digits = value?.replace(/\D/g, '') ?? '';
  if (digits.length < 4) return false;
  const year = Number(digits.slice(0, -2));
  const month = Number(digits.slice(-2));
  return Number.isInteger(year) && Number.isInteger(month) && year * 100 + month >= POST_921;
}

export function isPost921Completed(value: string | null | undefined): boolean {
  return completedSince(value, POST_921);
}

export function isNewSeismicGeneration(value: string | null | undefined): boolean {
  return completedSince(value, NEW_SEISMIC_GENERATION);
}

/** 使用資料包屋齡。舊資料僅有完工年月時，沿用最近交易時間作為基準。 */
export function getBuildingAgeYears(building: BuildingAgeData): number | null {
  const completion = readCompletion(building.builtYearMonth);
  if (!completion) return null;
  const { ageYears } = building;
  if (typeof ageYears === 'number' && Number.isFinite(ageYears) && ageYears >= 0) return ageYears;

  // 原始交易明細不受地圖價格篩選重算 latest／latestAny 影響。
  const date = building.transactions?.[0]?.date ?? building.latestAny?.date ?? building.latest?.date;
  if (!date || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)) return null;
  const [year, month] = date.split('-').map(Number);
  const age = year - completion.year - 1911 + (month - (completion.month ?? 6)) / 12;
  return age <= 150 ? Math.max(0, Math.round(age * 10) / 10) : null;
}

export function matchesAgeRangePreset(range: AgeRange, preset: AgeRange): boolean {
  return range.ageMin === preset.ageMin && range.ageMax === preset.ageMax;
}

export function toggleAgePreset(selection: AgeSelection, preset: AgeRange): AgeSelection {
  const range = !selection.ageRangeCustom && matchesAgeRangePreset(selection, preset) ? DEFAULT_AGE_RANGE : preset;
  return { ageMin: range.ageMin, ageMax: range.ageMax, ageRangeCustom: undefined };
}

export function isAgeBound(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_AGE_BOUND;
}

export function validateAgeRange({ ageMin, ageMax }: AgeRange): string | null {
  if ((ageMin != null && !isAgeBound(ageMin)) || (ageMax != null && !isAgeBound(ageMax))) {
    return `屋齡請輸入 0–${MAX_AGE_BOUND} 的整數年。`;
  }
  if (ageMin != null && ageMax != null && ageMin > ageMax) return '最小屋齡不可大於最大屋齡。';
  return null;
}

export function readAgeSelection(input: { ageMin?: unknown; ageMax?: unknown; ageRangeCustom?: unknown }): AgeSelection {
  const range = {
    ageMin: isAgeBound(input.ageMin) ? input.ageMin : null,
    ageMax: isAgeBound(input.ageMax) ? input.ageMax : null,
  };
  return validateAgeRange(range) ? DEFAULT_AGE_RANGE : {
    ...range,
    ...(input.ageRangeCustom === true && AGE_PRESETS.some((preset) => matchesAgeRangePreset(range, preset))
      ? { ageRangeCustom: true }
      : {}),
  };
}

export function hasBuildingAgeCondition({ ageMin, ageMax, post921, newSeismic }: BuildingAgeCriteria): boolean {
  return ageMin != null || ageMax != null || post921 || newSeismic;
}

export function matchBuildingAge(building: BuildingAgeData, criteria: BuildingAgeCriteria): 'match' | 'miss' | 'unknown' {
  if (!hasBuildingAgeCondition(criteria)) return 'match';
  const completion = building.builtYearMonth;
  if (!readCompletion(completion)) return 'unknown';
  if (criteria.ageMin != null || criteria.ageMax != null) {
    const age = getBuildingAgeYears(building);
    if (age === null) return 'unknown';
    if ((criteria.ageMin != null && age < criteria.ageMin) || (criteria.ageMax != null && age > criteria.ageMax)) return 'miss';
  }
  if (criteria.post921 && !isPost921Completed(completion)) return 'miss';
  if (criteria.newSeismic && !isNewSeismicGeneration(completion)) return 'miss';
  return 'match';
}

export function formatBuildingAge(building: BuildingAgeData): string {
  const age = getBuildingAgeYears(building);
  return age === null ? '屋齡不明' : `屋齡 ${age} 年`;
}

export function formatUnknownAgeNotice(count: number): string {
  return `另有 ${count.toLocaleString('zh-TW')} 棟不知道屋齡，沒有列入。預售屋不在資料內。`;
}
