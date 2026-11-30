// Google Sheets API の呼び出し（サーバー側だけ）。認証はサービスアカウント。
// テスト・デモ用に同じ操作ができる MockSheets も用意する。
import fs from "node:fs";
import path from "node:path";

export interface SheetsApi {
  /** スプレッドシート名とタブ名一覧 */
  meta(): Promise<{ title: string; tabs: string[] }>;
  /** 複数範囲をまとめて読み取る（API回数を減らす） */
  batchGet(ranges: string[]): Promise<string[][][]>;
  /** 複数範囲をまとめて書き込む */
  batchUpdate(data: { range: string; values: (string | number)[][] }[]): Promise<void>;
  batchClear(ranges: string[]): Promise<void>;
  readonly serviceEmail: string;
}

export class SheetsError extends Error {
  constructor(message: string, readonly code: "AUTH" | "PERMISSION" | "NOT_FOUND" | "TAB" | "RATE" | "NETWORK" | "CONFIG" | "OTHER", readonly retryable = false) {
    super(message);
  }
}

// ---------- 本物の Google Sheets API ----------
type Creds = { client_email: string; private_key: string };
export function loadServiceAccount(): Creds | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    const j = JSON.parse(text);
    return { client_email: j.client_email, private_key: j.private_key };
  }
  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    return { client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL, private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n") };
  }
  return null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class GoogleSheets implements SheetsApi {
  private token: { value: string; exp: number } | null = null;
  constructor(private spreadsheetId: string, private creds: Creds, private retries = 3) {}
  get serviceEmail() { return this.creds.client_email; }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const { JWT } = await import("google-auth-library");
    const jwt = new JWT({ email: this.creds.client_email, key: this.creds.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
    try {
      const t = await jwt.authorize();
      this.token = { value: t.access_token!, exp: t.expiry_date ?? Date.now() + 3000_000 };
      return this.token.value;
    } catch (e) {
      throw new SheetsError(`Google の認証に失敗しました。サービスアカウントの鍵（環境変数）が正しいか確認してください。（${(e as Error).message}）`, "AUTH");
    }
  }

  private async call(method: string, pathAndQuery: string, body?: unknown): Promise<unknown> {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${this.spreadsheetId}${pathAndQuery}`;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, { method, headers: { authorization: `Bearer ${await this.accessToken()}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
      } catch (e) {
        if (attempt < this.retries) { await sleep(1000 * 2 ** attempt); continue; }
        throw new SheetsError(`Google に接続できませんでした（通信エラー）。インターネット接続を確認してください。（${(e as Error).message}）`, "NETWORK", true);
      }
      if (res.ok) return res.json();
      const text = await res.text();
      if ((res.status === 429 || res.status >= 500) && attempt < this.retries) { await sleep(1000 * 2 ** attempt); continue; }
      if (res.status === 403) throw new SheetsError(`スプレッドシートを開く権限がありません。スプレッドシートの「共有」で ${this.serviceEmail} を「編集者」として追加してください。`, "PERMISSION");
      if (res.status === 404) throw new SheetsError("スプレッドシートが見つかりません。URLが正しいか、ファイルが削除されていないか確認してください。", "NOT_FOUND");
      if (res.status === 400 && /Unable to parse range/i.test(text)) throw new SheetsError(`指定したタブが見つかりません。タブ名（作業日報・経費入力など）が変わっていないか確認してください。`, "TAB");
      if (res.status === 429) throw new SheetsError("Google の利用回数の上限に達しました。しばらくしてから自動で再試行します。", "RATE", true);
      throw new SheetsError(`Google Sheets API エラー（${res.status}）：${text.slice(0, 300)}`, "OTHER", res.status >= 500);
    }
  }

  async meta() {
    const j = (await this.call("GET", "?fields=properties.title,sheets.properties.title")) as { properties: { title: string }; sheets: { properties: { title: string } }[] };
    return { title: j.properties.title, tabs: j.sheets.map((s) => s.properties.title) };
  }
  async batchGet(ranges: string[]) {
    const qs = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
    const j = (await this.call("GET", `/values:batchGet?${qs}&valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`)) as { valueRanges: { values?: unknown[][] }[] };
    return j.valueRanges.map((v) => (v.values ?? []).map((row) => row.map((c) => String(c ?? ""))));
  }
  async batchUpdate(data: { range: string; values: (string | number)[][] }[]) {
    if (!data.length) return;
    await this.call("POST", "/values:batchUpdate", { valueInputOption: "USER_ENTERED", data });
  }
  async batchClear(ranges: string[]) {
    if (!ranges.length) return;
    await this.call("POST", "/values:batchClear", { ranges });
  }
}

// ---------- テスト・デモ用のモック ----------
export function parseA1(range: string): { tab: string; c1: number; r1: number; c2: number | null; r2: number | null } {
  const m = range.match(/^(?:'((?:[^']|'')+)'|([^!]+))!([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/);
  if (!m) throw new SheetsError(`範囲の形式が正しくありません：${range}`, "OTHER");
  const tab = (m[1] ?? m[2]).replace(/''/g, "'");
  const col = (s: string) => s.split("").reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  return { tab, c1: col(m[3]), r1: Number(m[4] ?? 1) - 1, c2: m[5] ? col(m[5]) : null, r2: m[6] ? Number(m[6]) - 1 : null };
}

export class MockSheets implements SheetsApi {
  readonly serviceEmail = "atf-sync@example-project.iam.gserviceaccount.com";
  calls = { get: 0, update: 0 };
  failNext = 0; // テスト用：次のN回を通信エラーにする
  constructor(public tabs: Record<string, string[][]>, public title = "ATF FIELD 現場管理（モック）", private file?: string) {}

  static fromFile(file: string, init: () => Record<string, string[][]>): MockSheets {
    let tabs: Record<string, string[][]>;
    try { tabs = JSON.parse(fs.readFileSync(file, "utf8")); } catch { tabs = init(); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(tabs)); }
    return new MockSheets(tabs, undefined, file);
  }
  private persist() { if (this.file) fs.writeFileSync(this.file, JSON.stringify(this.tabs)); }
  private check() {
    if (this.failNext > 0) { this.failNext--; throw new SheetsError("Google に接続できませんでした（モックの通信エラー）", "NETWORK", true); }
  }
  async meta() { this.check(); return { title: this.title, tabs: Object.keys(this.tabs) }; }
  async batchGet(ranges: string[]) {
    this.check();
    this.calls.get++;
    return ranges.map((r) => {
      const a = parseA1(r);
      const grid = this.tabs[a.tab];
      if (!grid) throw new SheetsError("指定したタブが見つかりません。", "TAB");
      const rows = grid.slice(a.r1, a.r2 === null ? undefined : a.r2 + 1).map((row) => row.slice(a.c1, a.c2 === null ? undefined : a.c2 + 1).map((c) => c ?? ""));
      while (rows.length && rows[rows.length - 1].every((c) => c === "")) rows.pop();
      return rows.map((row) => { const out = [...row]; while (out.length && out[out.length - 1] === "") out.pop(); return out; });
    });
  }
  async batchUpdate(data: { range: string; values: (string | number)[][] }[]) {
    this.check();
    this.calls.update++;
    for (const d of data) {
      const a = parseA1(d.range);
      const grid = (this.tabs[a.tab] ??= []);
      d.values.forEach((row, i) => {
        const r = a.r1 + i;
        while (grid.length <= r) grid.push([]);
        row.forEach((v, j) => { const c = a.c1 + j; while (grid[r].length <= c) grid[r].push(""); grid[r][c] = String(v); });
      });
    }
    this.persist();
  }
  async batchClear(ranges: string[]) {
    this.check();
    for (const r of ranges) {
      const a = parseA1(r);
      const grid = this.tabs[a.tab] ?? [];
      for (let i = a.r1; i < grid.length && (a.r2 === null || i <= a.r2); i++) for (let c = a.c1; c < (grid[i]?.length ?? 0) && (a.c2 === null || c <= a.c2); c++) grid[i][c] = "";
    }
    this.persist();
  }
}
