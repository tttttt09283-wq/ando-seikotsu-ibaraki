import { prisma } from "../db";
import { defaultRootDir } from "../env";
import path from "node:path";

export async function getSettings() {
  const s = await prisma.companySettings.findUnique({ where: { id: 1 } });
  if (s) return s;
  const created = await prisma.companySettings.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
  await ensureDefaults();
  return created;
}

/** 初回だけ：品目マスタの初期値（自由に追加・編集できます） */
export async function ensureDefaults() {
  if ((await prisma.itemMaster.count()) > 0) return;
  const items = [
    ["人工", "人工", 0, "LABOR"],
    ["作業費", "式", 0, "LABOR"],
    ["交通費", "式", 0, "TRANSPORT"],
    ["材料費", "式", 0, "MATERIAL"],
    ["高速道路代", "式", 0, "HIGHWAY"],
    ["駐車場代", "式", 0, "PARKING"],
    ["出張費", "式", 0, "OTHER"],
    ["諸経費", "式", 0, "OTHER"],
    ["その他", "式", 0, "OTHER"],
  ] as const;
  await prisma.itemMaster.createMany({ data: items.map(([name, unit, unitPrice, kind], i) => ({ name, unit, unitPrice, kind, taxCategory: "T10", sortOrder: i })) });
}
export type Settings = Awaited<ReturnType<typeof getSettings>>;

export async function rootDir(): Promise<string> {
  const s = await getSettings();
  return s.pdfRootDir && path.isAbsolute(s.pdfRootDir) ? s.pdfRootDir : defaultRootDir();
}
export async function backupDir(): Promise<string> {
  const s = await getSettings();
  return s.backupDir && path.isAbsolute(s.backupDir) ? s.backupDir : path.join(await rootDir(), "バックアップ");
}

export async function getAppSetting<T>(key: string, fallback: T): Promise<T> {
  const r = await prisma.appSetting.findUnique({ where: { key } });
  if (!r) return fallback;
  try {
    return JSON.parse(r.value) as T;
  } catch {
    return fallback;
  }
}
export async function setAppSetting(key: string, value: unknown) {
  const v = JSON.stringify(value);
  await prisma.appSetting.upsert({ where: { key }, update: { value: v }, create: { key, value: v } });
}

export async function defaultBankAccount() {
  return (
    (await prisma.bankAccount.findFirst({ where: { active: true, isDefault: true } })) ??
    (await prisma.bankAccount.findFirst({ where: { active: true }, orderBy: { sortOrder: "asc" } }))
  );
}
