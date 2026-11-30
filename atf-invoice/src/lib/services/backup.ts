// バックアップと復元。SQLite は VACUUM INTO で整合性を保ったコピーを取る。
// 発行済み請求書PDF・銀行CSV原本は「世代整理」の対象外（バックアップZIPだけを整理する）。
import fs from "node:fs/promises";
import fssync from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { prisma } from "../db";
import { assetsDir, dataDir, dbFilePath } from "../env";
import { sha256 } from "../bank-csv";
import { todayJST, addDays, diffDays, weekday } from "../dates";
import { backupDir, rootDir } from "./settings";
import { UserError } from "./invoices";
import { isInside } from "../paths";
import { TZDate } from "@date-fns/tz";

const NAME_RE = /^ATF_backup_(\d{8})_(\d{6})_(MANUAL|AUTO|PRE_RESTORE)\.zip$/;

function stamp(now = new Date()) {
  const d = new TZDate(now.getTime(), "Asia/Tokyo");
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

type SqliteMod = { DatabaseSync: new (p: string, o?: { readOnly?: boolean }) => { prepare(s: string): { all(): unknown[]; get(): unknown }; close(): void } };
function sqlite(): SqliteMod {
  const mod = (process as unknown as { getBuiltinModule?: (n: string) => unknown }).getBuiltinModule?.("node:sqlite") as SqliteMod | undefined;
  if (!mod) throw new Error("この Node.js では復元前の検証ができません（Node.js 22.13 以上が必要です）");
  return mod;
}

/** SQLite ファイルの整合性を確認する */
export function verifySqlite(file: string): { ok: boolean; message: string; counts: Record<string, number> } {
  const { DatabaseSync } = sqlite();
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const r = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    const ok = r.length === 1 && r[0].integrity_check === "ok";
    const counts: Record<string, number> = {};
    for (const t of ["Invoice", "Customer", "WorkLog", "Payment", "BankTransaction"]) {
      try {
        counts[t] = Number((db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c);
      } catch {
        counts[t] = -1;
      }
    }
    return { ok, message: ok ? "整合性チェック OK" : r.map((x) => x.integrity_check).join(" / "), counts };
  } finally {
    db.close();
  }
}

async function addDir(zip: JSZip, dir: string, prefix: string) {
  if (!fssync.existsSync(dir)) return;
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) await addDir(zip, p, `${prefix}/${ent.name}`);
    else zip.file(`${prefix}/${ent.name}`, await fs.readFile(p));
  }
}

export async function createBackup(kind: "MANUAL" | "AUTO" | "PRE_RESTORE" = "MANUAL") {
  const dir = await backupDir();
  const tmp = path.join(dataDir(), "tmp", `vacuum_${Date.now()}.db`);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.mkdir(path.dirname(tmp), { recursive: true });
    await prisma.$executeRawUnsafe(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    const dbBuf = await fs.readFile(tmp);
    const zip = new JSZip();
    zip.file("atf.db", dbBuf);
    await addDir(zip, assetsDir(), "assets");
    // 請求書PDF・銀行CSV原本・帳票（保存先ルートからの相対パスで格納）
    const root = await rootDir();
    const files = await prisma.fileRecord.findMany();
    const missing: string[] = [];
    for (const f of files) {
      if (f.kind === "SEAL" || f.kind === "LOGO") continue; // assets に含まれる
      const buf = await fs.readFile(f.absPath).catch(() => null);
      if (!buf) {
        missing.push(f.absPath);
        continue;
      }
      const rel = isInside(root, f.absPath) ? path.relative(root, f.absPath) : path.join("_外部", path.basename(f.absPath));
      zip.file(`files/${rel.split(path.sep).join("/")}`, buf);
    }
    const settings = await prisma.companySettings.findUnique({ where: { id: 1 } });
    zip.file(
      "manifest.json",
      JSON.stringify({ app: "ATF Invoice Manager", format: 1, createdAt: new Date().toISOString(), kind, dbSha256: sha256(dbBuf), root, files: files.length, missingFiles: missing, companyName: settings?.companyName ?? "" }, null, 2),
    );
    const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 6 } });
    const target = path.join(dir, `ATF_backup_${stamp()}_${kind}.zip`);
    await fs.writeFile(target, out, { flag: "wx" });
    const log = await prisma.backupLog.create({ data: { kind, path: target, size: out.length, sha256: sha256(out), status: "OK" } });
    if (kind !== "PRE_RESTORE") await pruneBackups().catch(() => {});
    return { ...log, missing };
  } catch (e) {
    const msg = (e as Error).message;
    await prisma.backupLog.create({ data: { kind, path: dir, status: "FAILED", error: msg } }).catch(() => {});
    throw new UserError(`バックアップに失敗しました：${msg}　バックアップ先フォルダ（${dir}）が存在し、書き込めるか確認してください。`);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

export async function listBackups() {
  const dir = await backupDir();
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const out = [];
  for (const n of names) {
    const m = n.match(NAME_RE);
    if (!m) continue;
    const st = await fs.stat(path.join(dir, n));
    const d = m[1];
    out.push({ name: n, path: path.join(dir, n), date: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, time: m[2], kind: m[3], size: st.size });
  }
  return out.sort((a, b) => b.name.localeCompare(a.name));
}

/** 残す世代を決める（直近N日・直近N週・月次）。手動と復元前のバックアップは自動では消さない。 */
export function selectKeep(items: { name: string; date: string; kind: string }[], today: string, keep: { daily: number; weekly: number; monthly: number }): Set<string> {
  const keepSet = new Set<string>();
  const autos = items.filter((i) => i.kind === "AUTO").sort((a, b) => b.name.localeCompare(a.name));
  for (const i of items) if (i.kind !== "AUTO") keepSet.add(i.name);
  const daySeen = new Set<string>();
  const weekSeen = new Set<string>();
  const monthSeen = new Set<string>();
  for (const i of autos) {
    const age = diffDays(i.date, today);
    if (age < keep.daily && !daySeen.has(i.date)) {
      daySeen.add(i.date);
      keepSet.add(i.name);
    }
    const weekStart = addDays(i.date, -((weekday(i.date) + 6) % 7));
    if (age < keep.weekly * 7 && !weekSeen.has(weekStart)) {
      weekSeen.add(weekStart);
      keepSet.add(i.name);
    }
    const ym = i.date.slice(0, 7);
    if (monthSeen.size < keep.monthly && !monthSeen.has(ym)) {
      monthSeen.add(ym);
      keepSet.add(i.name);
    }
  }
  return keepSet;
}

export async function pruneBackups() {
  const s = await prisma.companySettings.findUnique({ where: { id: 1 } });
  const list = await listBackups();
  const keep = selectKeep(list, todayJST(), { daily: s?.backupKeepDaily ?? 7, weekly: s?.backupKeepWeekly ?? 4, monthly: s?.backupKeepMonthly ?? 12 });
  const dir = await backupDir();
  for (const b of list) {
    if (keep.has(b.name)) continue;
    if (!NAME_RE.test(b.name) || !isInside(dir, b.path)) continue; // バックアップZIP以外は絶対に消さない
    await fs.rm(b.path, { force: true });
    await prisma.backupLog.create({ data: { kind: b.kind, path: b.path, status: "PRUNED" } });
  }
}

async function resolveBackup(name: string) {
  if (!NAME_RE.test(name)) throw new UserError("バックアップファイル名が正しくありません");
  const dir = await backupDir();
  const p = path.join(dir, name);
  if (!isInside(dir, p)) throw new UserError("バックアップの場所が正しくありません");
  return p;
}

/** バックアップの内容確認と整合性検証（まだ復元しない） */
export async function inspectBackup(name: string) {
  const p = await resolveBackup(name);
  const zip = await JSZip.loadAsync(await fs.readFile(p));
  const manifestFile = zip.file("manifest.json");
  const dbFile = zip.file("atf.db");
  if (!manifestFile || !dbFile) throw new UserError("このZIPはATFのバックアップではありません");
  const manifest = JSON.parse(await manifestFile.async("string"));
  const dbBuf = await dbFile.async("nodebuffer");
  const shaOk = sha256(dbBuf) === manifest.dbSha256;
  const tmp = path.join(dataDir(), "tmp", `inspect_${Date.now()}.db`);
  await fs.mkdir(path.dirname(tmp), { recursive: true });
  await fs.writeFile(tmp, dbBuf);
  try {
    const v = verifySqlite(tmp);
    const fileCount = Object.keys(zip.files).filter((f) => f.startsWith("files/") && !zip.files[f].dir).length;
    return { name, manifest, shaOk, integrity: v, fileCount };
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

/** 復元：復元前バックアップ → 検証 → データベース差し替え → 不足しているファイルだけ戻す（既存ファイルは上書きしない） */
export async function restoreBackup(name: string) {
  const info = await inspectBackup(name);
  if (!info.shaOk || !info.integrity.ok) throw new UserError("バックアップの検証に失敗したため復元を中止しました：" + info.integrity.message);
  const pre = await createBackup("PRE_RESTORE");
  const p = await resolveBackup(name);
  const zip = await JSZip.loadAsync(await fs.readFile(p));
  const dbBuf = await zip.file("atf.db")!.async("nodebuffer");
  const dbPath = dbFilePath();
  await prisma.$disconnect();
  const staging = dbPath + ".restoring";
  await fs.writeFile(staging, dbBuf);
  await fs.rm(dbPath + "-wal", { force: true });
  await fs.rm(dbPath + "-shm", { force: true });
  await fs.rename(staging, dbPath);
  await prisma.$connect();
  // assets と ファイル（存在しないものだけ）
  let restoredFiles = 0;
  const root = info.manifest.root as string;
  for (const [fname, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    let target: string | null = null;
    if (fname.startsWith("assets/")) target = path.join(assetsDir(), ...fname.slice(7).split("/"));
    else if (fname.startsWith("files/") && root) target = path.join(root, ...fname.slice(6).split("/"));
    if (!target) continue;
    const base = fname.startsWith("assets/") ? assetsDir() : root;
    if (!isInside(base, target)) continue;
    if (fssync.existsSync(target)) continue;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, await entry.async("nodebuffer"), { flag: "wx" });
    restoredFiles++;
  }
  await prisma.backupLog.create({ data: { kind: "RESTORE", path: p, status: "OK", error: `復元前バックアップ：${pre.path}` } });
  return { preBackup: pre.path, restoredFiles, counts: info.integrity.counts };
}

export async function lastBackup() {
  return prisma.backupLog.findFirst({ where: { status: "OK", kind: { in: ["MANUAL", "AUTO"] } }, orderBy: { createdAt: "desc" } });
}

/** アプリ稼働中の日次バックアップ（その日にまだ取っていなければ取る） */
export async function dailyBackupIfNeeded() {
  const s = await prisma.companySettings.findUnique({ where: { id: 1 } });
  if (!s?.setupCompleted) return null;
  const last = await lastBackup();
  const today = todayJST();
  if (last && todayJST(last.createdAt) === today) return null;
  return createBackup("AUTO");
}
