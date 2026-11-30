import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";

const SHOTS = process.env.ATF_SHOTS;
const shot = async (p: Page, n: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true }); };
const mock = () => JSON.parse(fs.readFileSync("data/mock-sheet.json", "utf8"));
const toast = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible({ timeout: 60_000 });

test.describe.configure({ mode: "serial" });

test("権限：ログインしていないと見られない／パスワード違いは拒否", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("メールアドレス").fill("admin@example.com");
  await page.getByLabel("パスワード").fill("wrong-password");
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page.getByText("メールアドレスまたはパスワードが違います")).toBeVisible();
  const r = await request.get("/api/export?type=staff", { maxRedirects: 0 });
  expect([302, 307, 303]).toContain(r.status());
  expect((await request.post("/api/cron/sync")).status()).toBe(401);
});

test("連携 → 取得 → 承認 → 人件費 → 請求書 → 入金 → PL → 月締め", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("メールアドレス").fill("admin@example.com");
  await page.getByLabel("パスワード").fill("e2e-password-123");
  await page.getByRole("button", { name: "ログイン" }).click();
  await expect(page.getByRole("heading", { name: "ホーム" })).toBeVisible();

  // スプレッドシート連携の設定（URLから自動でIDを取り出す）
  await page.getByRole("link", { name: "スプレッドシート連携" }).first().click();
  await page.getByLabel("現場スプレッドシートのURL").fill("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0");
  await page.getByRole("button", { name: "保存する" }).click();
  await toast(page, "保存しました");
  await page.getByRole("button", { name: "接続テスト" }).click();
  await toast(page, "接続できました");
  // 本部から現場へ：スタッフ・現場一覧
  await page.getByRole("button", { name: "スタッフ・現場一覧を現場シートに反映" }).click();
  await toast(page, "補助マスタを更新しました");
  expect(mock()["補助マスタ"].map((r: string[]) => r[0])).toContain("山田 太郎");
  expect(JSON.stringify(mock())).not.toMatch(/15000|18000|300000/); // 給与・単価は書かない
  // 今すぐ更新
  await page.getByRole("button", { name: "今すぐ更新" }).click();
  await toast(page, /新規 5件/);
  await expect(page.getByText("スタッフ「知らない人」が本部に登録されていません")).toBeVisible();
  expect(mock()["作業日報"][3][8]).toMatch(/^[0-9a-f-]{36}$/); // IDのない行にIDを書き戻す
  await shot(page, "01-sync");
  // 2回目：重複しない
  await page.getByRole("button", { name: "今すぐ更新" }).click();
  await toast(page, /新規 0件/);

  // 日報の一括承認
  await page.goto("/reports?month=2026-11");
  await page.getByLabel("未承認をすべて選ぶ").check();
  await page.getByRole("button", { name: "選んだ日報をまとめて承認" }).click();
  await toast(page, "4件を承認しました");
  await shot(page, "02-reports");

  // 承認済みを現場で変更 → 通知
  const m = mock(); m["作業日報"][1][4] = "1.5"; fs.writeFileSync("data/mock-sheet.json", JSON.stringify(m));
  await page.goto("/sync");
  await page.getByRole("button", { name: "今すぐ更新" }).click();
  await toast(page, /確認が必要 1件/);
  await page.goto("/conflicts");
  await expect(page.getByText("承認済みの日報・経費が現場シートで変更されました")).toBeVisible();
  await shot(page, "03-conflict");
  await page.getByRole("button", { name: "本部の内容を残す" }).click();
  await page.getByLabel(/判断の理由/).fill("現場に確認済み・元の人工が正しい");
  await page.getByRole("button", { name: "実行する" }).click();
  await toast(page, "本部の内容を残しました");

  // 経費の承認と立替精算
  await page.goto("/expenses?month=2026-11");
  await page.getByLabel("すべて選ぶ").check();
  await page.getByRole("button", { name: "選んだ経費を承認" }).click();
  await toast(page, "1件を承認しました");
  await page.getByRole("button", { name: "選んだ立替を精算済みにする" }).click();
  await toast(page, "立替精算を記録しました（1,015円）");

  // 人件費
  await page.goto("/payroll?month=2026-11");
  await page.getByRole("button", { name: "2026年11月の人件費を計算する" }).click();
  await toast(page, "人件費（支給見込）を計算しました");
  await shot(page, "04-payroll");

  // 請求書（人工契約）
  await page.goto("/invoices/new");
  await page.getByLabel("① 取引先を選ぶ").selectOption({ label: "見本設備（デモ）" });
  await page.getByLabel("② 対象月を選ぶ").fill("2026-11");
  await page.getByRole("button", { name: /④ 人工・請求明細を自動で取り込む/ }).click();
  await expect(page.getByRole("heading", { name: "請求書（下書き）" })).toBeVisible();
  // 山田 1+1+1 + 佐藤 1 = 4人工 × 18,000 = 72,000、残業2h × 2,500 = 5,000 → 税込 84,700
  await expect(page.getByText("¥84,700").first()).toBeVisible();
  await shot(page, "05-invoice-draft");
  await page.getByRole("button", { name: "⑧ 確定してPDFを発行" }).click();
  await page.getByRole("button", { name: "確定する" }).click();
  await toast(page, /確定しました（請求書番号 202611-0001）。PDFを保存しました/);
  const pdf = await page.request.get(await page.getByRole("link", { name: "⑨ PDFを開く" }).getAttribute("href") as string);
  expect(pdf.status()).toBe(200);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
  // 二重請求防止
  await page.goto("/invoices/new");
  await page.getByLabel("① 取引先を選ぶ").selectOption({ label: "見本設備（デモ）" });
  await page.getByLabel("② 対象月を選ぶ").fill("2026-11");
  await page.getByRole("button", { name: /④ 人工・請求明細を自動で取り込む/ }).click();
  await expect(page.getByText("請求できる明細がありません")).toBeVisible();

  // 一部入金
  await page.goto("/payments");
  await page.getByLabel("入金金額（通帳に入った金額）").fill("50000");
  await page.getByLabel("202611-0001の入金").fill("50000");
  await page.getByRole("button", { name: "入金を登録する" }).click();
  await toast(page, "入金を登録しました");
  await expect(page.getByText("一部入金").first()).toBeVisible();

  // PL・ホーム
  await page.goto("/pl?year=2026");
  await expect(page.getByRole("heading", { name: "経営分析（PL）" })).toBeVisible();
  await shot(page, "06-pl");
  await page.goto("/?month=2026-11");
  await expect(page.getByText("¥77,000")).toBeVisible(); // 今月の確定売上（税抜）
  await shot(page, "07-home");

  // 月締め
  await page.goto("/reports?month=2026-11&status=pending");
  await page.goto("/closing");
  await page.getByRole("button", { name: "この月を締める" }).first().click();
  await page.getByRole("button", { name: "実行する" }).click();
  await toast(page, /月を締めました|未承認の日報/);
  for (const p of ["/projects", "/staff", "/revenue", "/cash", "/schedules", "/export", "/settings", "/clients"]) {
    await page.goto(p);
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.getByText("Application error")).toHaveCount(0);
  }
});

test("スマートフォン幅でも使える", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, locale: "ja-JP" });
  const p = await ctx.newPage();
  await p.goto("http://127.0.0.1:3401/login");
  await p.getByLabel("メールアドレス").fill("admin@example.com");
  await p.getByLabel("パスワード").fill("e2e-password-123");
  await p.getByRole("button", { name: "ログイン" }).click();
  await expect(p.getByRole("heading", { name: "ホーム" })).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
  await p.getByRole("button", { name: "メニューを開く" }).click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await ctx.close();
});
