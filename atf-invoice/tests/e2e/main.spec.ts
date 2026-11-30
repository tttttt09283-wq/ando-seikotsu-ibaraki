import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";

const ROOT = "/tmp/atf-e2e/root";
const SHOTS = process.env.ATF_SHOTS;
async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
}

test.describe.configure({ mode: "serial" });

test("初回セットアップ → 取引先 → 日報 → 請求書発行 → 入金 → バックアップ", async ({ page }) => {
  // STEP 1 会社情報
  await page.goto("/");
  await expect(page).toHaveURL(/\/setup/);
  await page.getByLabel("会社名").fill("ATFサービス（テスト）");
  await page.getByLabel("代表者名").fill("テスト 太郎");
  await page.getByLabel("住所").fill("大阪府テスト市1-2-3");
  await page.getByLabel("電話番号").fill("000-0000-0000");
  await shot(page, "01-setup");
  await page.getByRole("button", { name: "保存して次へ" }).click();
  // STEP 2 振込先
  await expect(page.getByText("STEP 2：振込先")).toBeVisible();
  await page.getByLabel("金融機関名").fill("テスト銀行");
  await page.getByLabel("支店名").fill("本店");
  await page.getByLabel("口座番号").fill("1234567");
  await page.getByLabel("口座名義").fill("ｴｰﾃｨｰｴﾌｻｰﾋﾞｽ");
  await page.getByRole("button", { name: "保存して次へ" }).click();
  // STEP 3 角印（スキップ）
  await expect(page.getByText("STEP 3：会社角印")).toBeVisible();
  await page.getByRole("button", { name: "あとで設定する（スキップ）" }).click();
  for (const step of [4, 5, 6]) {
    await expect(page.getByText(new RegExp(`STEP ${step}：`))).toBeVisible();
    await page.getByRole("button", { name: "保存して次へ" }).click();
  }
  // STEP 7 PDF保存先
  await expect(page.getByText("STEP 7：PDF保存先")).toBeVisible();
  await page.getByLabel(/保存先のフォルダ/).fill(ROOT);
  await page.getByRole("button", { name: "保存して次へ" }).click();
  await expect(page.getByText("STEP 8：バックアップ先")).toBeVisible();
  await page.getByRole("button", { name: "保存して次へ" }).click();
  // STEP 9 取引先
  await expect(page.getByText("STEP 9：取引先登録")).toBeVisible();
  await page.locator('input[name="name"]').fill("城本設備");
  await page.getByLabel(/会社名フリガナ/).fill("シロモトセツビ");
  await page.getByLabel(/銀行振込人名/).fill("ｼﾛﾓﾄｾﾂﾋﾞ(ｶ");
  await page.getByRole("button", { name: "保存して次へ" }).click();
  await expect(page.getByText("STEP 10：利用開始")).toBeVisible();
  await page.getByRole("button", { name: "利用を開始する" }).click();
  await expect(page.getByRole("heading", { name: "ホーム" })).toBeVisible();
  expect(fs.existsSync(`${ROOT}/請求書`)).toBe(true);

  // 日報入力（0.5人工 + 交通費）
  await page.getByRole("link", { name: "今日の日報を入力" }).click();
  await expect(page.getByRole("heading", { name: "日報入力" })).toBeVisible();
  await page.getByLabel("取引先").selectOption({ label: "城本設備" });
  await page.getByPlaceholder("新しい現場名（任意）").fill("テスト現場A");
  await page.getByLabel("作業内容").fill("配管工事");
  await page.getByRole("button", { name: "0.5", exact: true }).click();
  await page.getByLabel("交通費（円）").fill("1015");
  await expect(page.getByText("¥10,015").first()).toBeVisible();
  await shot(page, "02-worklog");
  await page.getByRole("button", { name: "登録する" }).click();
  await expect(page.getByText(/1件の日報を登録しました/)).toBeVisible();

  // 日報一覧 → 日報から請求書
  await page.goto("/worklogs");
  await expect(page.getByRole("cell", { name: "テスト現場A" })).toBeVisible();
  await page.getByRole("link", { name: /未請求1件から請求書を作る/ }).click();
  await page.getByRole("button", { name: "下書きを作成して編集へ" }).click();
  await expect(page).toHaveURL(/\/invoices\/\d+\/edit/);
  // 明細を追加：数量3 単価18000（添付請求書の例と同じ合計にする）
  await page.getByRole("button", { name: "行を追加" }).click();
  const last = page.locator("div.rounded-lg.border").filter({ hasText: /No\.\d/ }).last();
  await last.getByLabel("品目・作業内容").fill("作業費");
  await last.getByLabel("数量").fill("3");
  await last.getByLabel("単価").fill("18000");
  await page.getByRole("button", { name: "行を追加" }).click();
  const last2 = page.locator("div.rounded-lg.border").filter({ hasText: /No\.\d/ }).last();
  await last2.getByLabel("品目・作業内容").fill("作業費（追加）");
  await last2.getByLabel("数量").fill("0.5");
  await last2.getByLabel("単価").fill("18000");
  // 0.5×18000 + 1015 + 54000 + 9000 = 73015 → 税 7302 → 80317
  await expect(page.getByText("¥80,317").first()).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "03-invoice-editor");
  await page.getByRole("button", { name: "確認画面へ進む" }).click();
  await expect(page.getByText("発行前の確認")).toBeVisible();
  await shot(page, "04-confirm");
  await page.getByRole("button", { name: "正式発行してPDFを保存" }).click();
  await page.getByRole("button", { name: "発行する" }).click();
  await expect(page.getByRole("status").filter({ hasText: "発行しました。PDFを保存しました" })).toBeVisible({ timeout: 30000 });
  await expect(page.getByRole("heading", { name: /請求書 INV-\d{6}-0001/ })).toBeVisible();
  const dirs = fs.readdirSync(`${ROOT}/請求書`);
  expect(dirs.length).toBe(1);
  await shot(page, "05-issued");

  // 送付記録
  await page.getByRole("button", { name: "送付済みにする" }).click();
  await expect(page.getByText("送付済みとして記録しました")).toBeVisible();

  // 入金チェック（振込手数料330円差引 → 確認待ち）
  await page.goto("/invoices");
  await page.getByTitle("入金チェック").first().click();
  await expect(page.getByRole("heading", { name: "入金の確認・登録" })).toBeVisible();
  await page.getByLabel(/今回の入金額/).fill("79987");
  await expect(page.getByText(/未入金の差額 ¥330/)).toBeVisible();
  await shot(page, "06-payment");
  await page.getByRole("button", { name: "確認して入金を登録する" }).click();
  await expect(page.getByRole("heading", { name: "入金管理" })).toBeVisible();
  await expect(page.getByText("確認待ちの差額（振込手数料など）")).toBeVisible();
  await shot(page, "07-payments");
  // 承認 → 入金済み
  await page.getByRole("link", { name: /INV-\d{6}-0001/ }).first().click();
  await page.getByRole("button", { name: "承認", exact: true }).click();
  await page.getByRole("button", { name: "承認する" }).click();
  await expect(page.getByText("入金済み").first()).toBeVisible();

  // バックアップ
  await page.goto("/settings/backup");
  await page.getByRole("button", { name: "今すぐバックアップ" }).click();
  await expect(page.getByText(/バックアップを作成しました/)).toBeVisible({ timeout: 30000 });

  // その他の画面が表示できること
  for (const [path, heading] of [["/", "ホーム"], ["/analytics", "売上分析"], ["/calendar", /カレンダー/], ["/files", "ファイル管理"], ["/reports", "帳票・データ出力"], ["/customers", "取引先管理"], ["/sites", "現場管理"], ["/bank", "銀行明細の取込・照合"], ["/settings", "設定"], ["/invoices/bulk", "月末一括請求書作成"]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, exact: typeof heading === "string" }).first()).toBeVisible();
    await shot(page, `10-${path.replace(/\//g, "_") || "home"}`);
  }
  // 帳票CSV
  const res = await page.request.get("/api/reports?type=invoices&start=2000-01-01&end=2100-12-31&format=csv");
  expect(res.status()).toBe(200);
  const csv = await res.text();
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain("城本設備");
});

test("スマートフォン表示：下部メニューと日報入力", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "ja-JP" });
  const page = await ctx.newPage();
  await page.goto("http://127.0.0.1:3331/");
  await expect(page.getByRole("link", { name: "日報入力" }).last()).toBeVisible();
  await page.getByRole("link", { name: "日報入力" }).last().click();
  await expect(page.getByRole("heading", { name: "日報入力" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBe(false);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/20-mobile-worklog.png`, fullPage: true });
  await page.getByRole("button", { name: "その他" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await ctx.close();
});
