# ARCHITECTURE（構成・データベース設計）

## 1. 技術構成

| 区分 | 採用 | 備考 |
|---|---|---|
| フレームワーク | Next.js 15.5（App Router）＋ React 19 | サーバーコンポーネント＋サーバーアクション |
| 言語 | TypeScript 5.9 | `strict` |
| UI | Tailwind CSS 4、shadcn/ui 方式の部品（`src/components/ui.tsx`）、lucide-react | 下記「変更点」参照 |
| DB | SQLite ＋ Prisma 6.19 | マイグレーション：`prisma/migrations` |
| PDF | Playwright 1.63（Chromium）の `page.pdf()` | 文字検索可能なPDF |
| 日本語フォント | Noto Sans JP（@fontsource、同梱） | Mac/Windowsの環境差をなくす |
| グラフ | Recharts 3 | |
| 入力検証 | Zod 3 ＋ React Hook Form 7（@hookform/resolvers） | 画面とサーバーで同じスキーマ |
| CSV | PapaParse、iconv-lite（Shift-JIS/CP932） | |
| 日付 | date-fns 4 ＋ @date-fns/tz（Asia/Tokyo）、@holiday-jp/holiday_jp（祝日） | |
| ZIP | JSZip | バックアップ・一括ダウンロード |
| テスト | Vitest 3、Playwright Test | |

### 要件からの変更点と理由
- **shadcn/ui**：CLI がインターネット上のレジストリから部品を取得する方式のため、オフラインでも再現できるよう、同じ設計（Tailwind＋`class-variance-authority`＋`tailwind-merge`）の部品をプロジェクト内に直接置いた。見た目・使い方は shadcn/ui と同等。Radix UI は使わず、ダイアログは軽量な自前実装。
- **Prisma 6 系**を採用（7 系はドライバーアダプター必須など構成が変わったばかりのため、安定版の 6.19 を固定）。
- **TypeScript 5.9 固定**（最新の 7 系は Next.js との互換性が未確認）。
- **Playwright 1.63 固定**：PDF生成用 Chromium と版を合わせるため。初回セットアップで `npx playwright install chromium` を実行。
- **復元前の整合性検証**に Node.js 組み込みの `node:sqlite`（22.13以上）を使用（ネイティブ部品の追加ビルドを避けるため）。
- Excel（.xlsx）出力は、追加ライブラリを増やさないため CSV（UTF-8 BOM付き、Excelで開ける）で代替。

## 2. フォルダ構成

```
atf-invoice/
  prisma/schema.prisma, migrations/     データベース定義
  src/lib/                               計算・共通処理（画面に依存しない純粋な関数）
    money.ts           金額・税計算（整数円、税率ごとに1回の端数処理）
    dates.ts           日付（日本時間）、締め日・支払期限・休日調整
    payment-status.ts  未入金残高・入金状況・期限超過・滞留区分の判定
    worklog-calc.ts    日報の金額、日報→請求書明細の集計
    numbering.ts       請求書番号の形式
    paths.ts           ファイル名の禁止文字処理、パストラバーサル防止
    bank-csv.ts / bank-labels.ts  CSV読込・文字コード判定・振込人名正規化・照合候補
    csv-export.ts      CSV出力（BOM・CSVインジェクション対策）
    invoice-html.ts    請求書の印刷用HTML（PDFとプレビューで共通）
    messages.ts        送付文・入金確認依頼文
    schemas.ts         Zod の入力スキーマ
    services/          DB操作（トランザクション）・PDF・ファイル保存・バックアップ・集計
  src/app/               画面（(app) 以下）と API（api/）、actions.ts（サーバーアクション）
  src/components/        画面部品
  tests/unit, tests/integration, tests/e2e
  scripts/               デモデータ、コマンドバックアップ、E2E用サーバー
```

## 3. 計算の一元化
- 金額は**すべて整数円**。数量は 1000 倍の整数（`quantityX1000`、0.5人工＝500）。浮動小数点で金額を計算しない。
- 消費税：税率区分（10%/8%/非課税/不課税）ごとに対象額を合計し、**税率ごとに1回だけ**端数処理（四捨五入・切り捨て・切り上げ）。税込入力は `税込×税率/(100+税率)` を端数処理。値引き行は同じ税率の対象額から差し引く（`money.ts calcInvoice`）。
- 未入金残高＝請求額−有効な入金充当額−承認済み調整額（`payment-status.ts invoiceBalance`）。ダッシュボード・一覧・帳票はすべて `services/queries.ts` を通して同じ関数で計算する。
- 請求額（請求日基準）・作業金額（作業日基準）・実入金額（入金日基準、返金控除）を別々に集計する。入金率は「同じ期間に発行した請求書への充当額÷請求額」で、当月の実入金額と区別する。
- 原価・支出は扱わないため、利益・資金繰りは算出しない（画面にも明記）。

## 4. 重要処理の流れ

### 請求書の発行（`services/invoices.ts`）
1. 発行前チェック（必須項目・金額0円以下・他の請求書と日報の重複など）
2. **トランザクション**：状態が下書きであることを再確認 → 対象日報が他の請求書で請求済みでないか再確認 → 番号採番（`InvoiceNumberSequence` をインクリメント、既存番号と衝突しないまで）→ 会社情報・取引先・振込先・角印のスナップショット保存 → `InvoiceWorkLog.billedWorkLogId`（UNIQUE）をセット → 状態 `ISSUING`
3. PDF生成（フォント読み込み完了を待つ）→ 保存先へ**上書きせず**保存（`wx` フラグ、同名時は `_2`）→ 読み直してハッシュ照合
4. **トランザクション**：FileRecord（パス・SHA-256・サイズ）・InvoiceVersion（版のスナップショット）登録 → 状態 `ISSUED`
- 3 が失敗したら `ISSUING` のまま `issueError` を記録。番号は確保済みで再利用しない。画面の「PDF作成を再実行」（`finalizeIssue`）で復旧。
- 修正・再発行：旧版の PDF と版スナップショットを残し、版番号＋1で `…_v2.pdf` を新たに保存。発行済みを直接上書きしない。
- 取消：入金充当がある場合は拒否（先に入金取消）。日報の `billedWorkLogId` を外し、日報状態を再計算。番号は再利用しない。

### 二重請求の防止
- 日報の状態 `UNBILLED / IN_DRAFT / BILLED` を紐付けから毎回再計算。
- 発行時に再確認＋ DB の UNIQUE 制約（`InvoiceWorkLog.billedWorkLogId`）。
- 他の下書きと共有している日報は警告（発行前確認・月末一括で除外）。

### 入金（`services/payments.ts`）
- 入金（Payment：実際に受け取った金額）と充当（PaymentAllocation）を分離。1つの入金を複数請求書へ、1つの請求書に複数の入金を充当できる。
- 充当額は請求書の未入金残高まで。余りは**未充当残高（過入金）**として入金側に残り、後で他の請求書へ充当、または返金（kind=REFUND）を記録。
- 振込手数料差引：差額を PaymentAdjustment（TRANSFER_FEE）として登録。`PENDING`（確認待ち）は残高を減らさない。ユーザーが承認（APPROVED）して初めて入金済みになる。
- 取消・修正は物理削除せず状態変更＋AuditLog に修正前の内容を保存。

### 銀行CSV（`services/bank.ts`）
- 文字コード判定：BOM → UTF-8 として正しいか → CP932。列は見出しから推測し、画面で対応付け・銀行ごとのテンプレート保存。
- 重複判定キー：口座識別子＋（銀行取引ID または 日付・入出金額・正規化振込人名・摘要・残高）＋同一ファイル内の出現順。完全一致の別取引を消さず、既存と一致した行は「重複の疑い」として初期状態で未選択にする（ユーザーが選べば登録可）。ファイルハッシュでも再取込を警告。
- 照合候補（一致・複数候補・金額差異・手数料差引・合算・照合不可）を表示するだけで、入金確定は確認画面でユーザーが行う。

## 5. データベース設計

主なテーブル（`prisma/schema.prisma` にコメント付きで定義）：

| テーブル | 用途 | 主な制約・インデックス |
|---|---|---|
| CompanySettings | 会社情報・請求書設定・保存先・通知・バックアップ世代（1行） | id=1 |
| BankAccount | 振込先（複数） | 使用停止で無効化 |
| Customer | 取引先（締め日・支払月・支払日・休日扱い・手数料負担 等） | code UNIQUE、status、deletedAt（論理削除） |
| CustomerPayerAlias | 振込人名の別名（正規化済み） | (customerId, normalized) UNIQUE |
| Site | 現場 | code UNIQUE、customerId FK |
| WorkLog / WorkLogExpense | 日報と経費（交通費・高速・駐車場・材料・その他） | workDate、(customerId, billingStatus) |
| ItemMaster | 品目マスタ | |
| Invoice | 請求書（発行状況・送付状況を別管理、金額・税率別内訳、発行時スナップショット） | invoiceNumber UNIQUE、(status, issueDate)、dueDate |
| InvoiceItem | 明細 | invoiceId FK（Cascade） |
| InvoiceWorkLog | 請求書と日報の紐付け | (invoiceId, workLogId) UNIQUE、**billedWorkLogId UNIQUE** |
| InvoiceVersion | 版ごとのスナップショットとPDF | (invoiceId, version) UNIQUE |
| InvoiceNumberSequence | 採番（範囲ごとの最終番号） | scopeKey UNIQUE |
| Payment / PaymentAllocation / PaymentAdjustment | 入金・充当・調整（手数料・値引き等） | 状態で取消管理 |
| BankCsvTemplate / BankImportBatch / BankTransaction / BankReconciliation | 銀行CSVの列設定・取込履歴・明細・照合履歴 | dedupeKey、fileHash |
| DeliveryLog | 送付記録（版番号付き） | |
| Notification | 非表示にしたお知らせのキー | key UNIQUE |
| SalesTarget | 売上目標（月0＝年間） | (year, month) UNIQUE |
| FileRecord | 保存ファイル（パス・SHA-256・版・日付） | absPath UNIQUE |
| AuditLog | 操作履歴（修正前後・理由） | (entity, entityId)、createdAt |
| BackupLog | バックアップ・復元・整理の記録 | |
| AppSetting / TextTemplate / PlannedWorkDay | 汎用設定・文例・稼働予定日 | |

- 作成日時・更新日時：主要テーブルに `createdAt` / `updatedAt`。
- 日付は日本時間の `YYYY-MM-DD` 文字列で保存（タイムゾーンによる日付ずれを防ぐ）。
- 将来の支出管理・固定費・銀行残高は、新しいテーブル（例：Expense, FixedCost, BankBalance）を追加して `analytics.ts` に集計を足す構成。

## 6. セキュリティ
- `127.0.0.1` にのみバインド（`next start -H 127.0.0.1`）。middleware で Host ヘッダーを localhost 系に限定（DNSリバインディング対策）。
- サーバーアクションは Next.js の Origin 照合（CSRF対策）。変更系 API は Origin を確認。
- 入力はすべて Zod 等で検証、DB は Prisma（パラメータ化クエリ）、HTML 出力はエスケープ（React／`invoice-html.ts` の `esc`）。
- アップロード：画像は中身（シグネチャ）で PNG/JPEG を判定・2MBまで、PDFは `%PDF-` 判定・20MBまで、CSVは5MBまで・バイナリ拒否。
- ファイル保存・ダウンロード・フォルダを開く操作は、保存先ルート内に限定（`safeJoin` / `isInside`）。ダウンロードは DB に登録済みのファイルIDのみ。
- PDF生成時は Chromium の外部通信をすべて遮断し、同梱フォントのみ供給。
- 実データ（DB・角印・PDF・バックアップ・.env）は `.gitignore` で除外。APIキー等は使用していない。
