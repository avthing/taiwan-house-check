/** 學區（#64）：建置腳本、公開輸出與介面共用的型別。 */
export type SchoolLevel = 'elementary' | 'junior';

/** basic＝基本學區；shared＝共同學區；free＝自由學區。 */
export type SchoolKind = 'basic' | 'shared' | 'free';

export type SchoolMatch = {
  name: string;
  kind: SchoolKind;
  /** 僅憑里、鄰無法判定（例如以道路或門牌號碼分界），畫面標「需確認」。 */
  needsConfirm: boolean;
};

/** 逐棟點位的 `schools` 屬性；空陣列代表該學制「無資料」。 */
export type BuildingSchools = {
  year: number;
  elementary: SchoolMatch[];
  junior: SchoolMatch[];
};

/** 學區表解析後的一條規則：某校涵蓋某區某里的哪些鄰。 */
export type SchoolRule = {
  level: SchoolLevel;
  school: string;
  /** 行政區，例如「大安區」。 */
  district: string;
  /** 村里名，一律含「里」或「村」字。 */
  village: string;
  /** null＝全里；否則為含端點的鄰號區間。 */
  lins: Array<[number, number]> | null;
  kind: SchoolKind;
  needsConfirm: boolean;
};
