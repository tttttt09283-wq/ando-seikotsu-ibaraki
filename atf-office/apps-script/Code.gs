/**
 * ATF FIELD 現場管理 ― スプレッドシート初期構築スクリプト（Google Apps Script）
 *
 * 使い方（docs/現場スプレッドシート設定手順.md も参照）
 *   1. Google スプレッドシートを新規作成し、名前を「ATF FIELD 現場管理」にする
 *   2. メニュー「拡張機能」→「Apps Script」を開き、このファイルの内容を貼り付けて保存
 *   3. 下の SERVICE_ACCOUNT_EMAIL に本部システム用のサービスアカウントのメールアドレスを入れる
 *   4. 関数「setupATFField」を選んで「実行」（初回は権限の確認が出るので「許可」）
 *
 * 何度実行しても、既存のデータ・タブ・ファイルを消したり重複して作ったりしません。
 * 既存のデータがあるときは、実行前にスプレッドシートのコピー（バックアップ）を作ります。
 * 列の並び（タブの見出し）は本部システム（src/lib/sheets/layout.ts）と同じです。変更しないでください。
 */

// 本部システムのサービスアカウント（保護された列・タブに書き込めるようにする）
var SERVICE_ACCOUNT_EMAIL = 'atf-sync@YOUR-PROJECT.iam.gserviceaccount.com';

var TABS = {
  home: 'ホーム',
  report: '作業日報',
  expense: '経費入力',
  schedule: '現場予定',
  monthly: '月間実績',
  master: '補助マスタ'
};
var REPORT_COLS = ['作業日', '氏名', '現場名', '工種', '人工数', '残業時間', '作業内容', '備考', 'レコードID', '作成日時', '更新日時'];
var EXPENSE_COLS = ['利用日', '氏名', '現場名', '経費科目', '支払先', '金額（税込）', '支払方法', '領収書URL', '備考', 'レコードID', '作成日時', '更新日時'];
var SCHEDULE_COLS = ['作業日', '現場名', '集合時間', '現場住所', '担当スタッフ', '作業内容', '注意事項', 'レコードID'];
var MASTER_COLS = ['スタッフ名', '現場名', '工種', '経費科目', '支払方法', '人工数'];
var ROWS = 1000;
var GREEN = '#1b7f4b', INPUT = '#fff9db', AUTO = '#eeeeee', PROTECT_TAG = 'ATF保護:';

function setupATFField() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('スプレッドシートから「拡張機能 → Apps Script」で開いて実行してください。');
  if (ss.getName().indexOf('ATF FIELD') !== 0) ss.rename('ATF FIELD 現場管理');

  // 既存データがあれば、変更前にバックアップ（コピー）を作る
  var hasData = [TABS.report, TABS.expense].some(function (n) { var s = ss.getSheetByName(n); return s && s.getLastRow() > 1; });
  if (hasData) {
    var stamp = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyyMMdd_HHmmss');
    DriveApp.getFileById(ss.getId()).makeCopy('バックアップ_' + stamp + '_' + ss.getName());
  }

  // 列の並びを確認（違う場合は中止して壊さない）
  checkHeaders_(ss, TABS.report, REPORT_COLS);
  checkHeaders_(ss, TABS.expense, EXPENSE_COLS);
  checkHeaders_(ss, TABS.schedule, SCHEDULE_COLS);

  var master = setupMaster_(ss);
  var report = setupInputTab_(ss, TABS.report, REPORT_COLS, [130, 120, 170, 110, 80, 90, 260, 200], 8);
  var expense = setupInputTab_(ss, TABS.expense, EXPENSE_COLS, [130, 120, 170, 130, 150, 110, 120, 220, 200], 9);
  setupReportValidation_(report, master);
  setupExpenseValidation_(expense, master);
  var schedule = setupSchedule_(ss);
  var monthly = setupMonthly_(ss);
  var home = setupHome_(ss, report, expense, schedule, monthly);

  // タブの並び
  [home, report, expense, schedule, monthly, master].forEach(function (s, i) { ss.setActiveSheet(s); ss.moveActiveSheet(i + 1); });
  ss.setActiveSheet(home);

  installTrigger_(ss);
  SpreadsheetApp.getUi().alert('ATF FIELD 現場管理の準備が完了しました。\n\n次に、本部システムの「スプレッドシート連携」画面にこのスプレッドシートのURLを登録し、「接続テスト」を押してください。');
}

function checkHeaders_(ss, name, cols) {
  var s = ss.getSheetByName(name);
  if (!s || s.getLastRow() === 0) return;
  var head = s.getRange(1, 1, 1, cols.length).getDisplayValues()[0];
  var empty = head.every(function (h) { return h === ''; });
  if (empty) return;
  for (var i = 0; i < cols.length; i++) {
    if (head[i] !== cols[i]) throw new Error('タブ「' + name + '」の ' + (i + 1) + '列目が「' + head[i] + '」になっています（正しくは「' + cols[i] + '」）。列を移動・削除していないか確認してください。データ保護のため処理を中止しました。');
  }
}

function sheet_(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function header_(s, cols) {
  s.getRange(1, 1, 1, cols.length).setValues([cols]).setBackground(GREEN).setFontColor('#ffffff').setFontWeight('bold').setFontSize(12).setVerticalAlignment('middle');
  s.setFrozenRows(1);
  s.setRowHeight(1, 34);
}

function setupInputTab_(ss, name, cols, widths, inputCount) {
  var s = sheet_(ss, name);
  header_(s, cols);
  if (s.getMaxRows() < ROWS) s.insertRowsAfter(s.getMaxRows(), ROWS - s.getMaxRows());
  if (s.getMaxColumns() < cols.length) s.insertColumnsAfter(s.getMaxColumns(), cols.length - s.getMaxColumns());
  s.getRange(2, 1, ROWS - 1, inputCount).setBackground(INPUT).setFontSize(12);
  s.getRange(2, inputCount + 1, ROWS - 1, cols.length - inputCount).setBackground(AUTO).setFontColor('#666666');
  s.getRange(2, 1, ROWS - 1, 1).setNumberFormat('yyyy/mm/dd');
  for (var i = 0; i < widths.length; i++) s.setColumnWidth(i + 1, widths[i]);
  // レコードID・作成日時・更新日時は非表示＋保護（本部システムとスクリプトだけが書き込む）
  s.hideColumns(inputCount + 1, cols.length - inputCount);
  protect_(s.getRange(1, inputCount + 1, ROWS, cols.length - inputCount), name + 'の自動管理列');
  protect_(s.getRange(1, 1, 1, cols.length), name + 'の見出し');
  return s;
}

function setupMaster_(ss) {
  var s = sheet_(ss, TABS.master);
  header_(s, MASTER_COLS);
  if (s.getLastRow() < 2) {
    // 初期値（本部システムから上書きされます）
    s.getRange(2, 5, 5, 1).setValues([['会社現金'], ['会社カード'], ['銀行振込'], ['スタッフ立替'], ['その他']]);
    s.getRange(2, 6, 4, 1).setValues([[0.5], [1], [1.5], [2]]);
  }
  s.getRange(2, 1, ROWS - 1, MASTER_COLS.length).setBackground(AUTO);
  protect_(s.getRange(1, 1, ROWS, MASTER_COLS.length), '補助マスタ（本部システムが更新）');
  return s;
}

function list_(master, col, allowOther) {
  var range = master.getRange(2, col, ROWS - 1, 1);
  return SpreadsheetApp.newDataValidation().requireValueInRange(range, true).setAllowInvalid(!!allowOther)
    .setHelpText(allowOther ? '一覧から選ぶか、数字を入力してください' : '一覧から選んでください').build();
}

function setupReportValidation_(s, master) {
  var n = ROWS - 1;
  s.getRange(2, 1, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).setHelpText('日付を入力してください（例：2026/11/30）').build());
  s.getRange(2, 2, n, 1).setDataValidation(list_(master, 1));
  s.getRange(2, 3, n, 1).setDataValidation(list_(master, 2));
  s.getRange(2, 4, n, 1).setDataValidation(list_(master, 3));
  s.getRange(2, 5, n, 1).setDataValidation(list_(master, 6, true));
  s.getRange(2, 6, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberBetween(0, 24).setAllowInvalid(false).setHelpText('残業時間を数字で入力（例：1.5）').build());
}

function setupExpenseValidation_(s, master) {
  var n = ROWS - 1;
  s.getRange(2, 1, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false).build());
  s.getRange(2, 2, n, 1).setDataValidation(list_(master, 1));
  s.getRange(2, 3, n, 1).setDataValidation(list_(master, 2));
  s.getRange(2, 4, n, 1).setDataValidation(list_(master, 4));
  s.getRange(2, 6, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberGreaterThan(0).setAllowInvalid(false).setHelpText('税込の金額を数字で入力（例：1500）').build()).setNumberFormat('#,##0');
  s.getRange(2, 7, n, 1).setDataValidation(list_(master, 5));
}

function setupSchedule_(ss) {
  var s = sheet_(ss, TABS.schedule);
  header_(s, SCHEDULE_COLS);
  var w = [110, 170, 80, 220, 200, 220, 220];
  for (var i = 0; i < w.length; i++) s.setColumnWidth(i + 1, w[i]);
  s.hideColumns(SCHEDULE_COLS.length);
  s.getRange(2, 1, ROWS - 1, SCHEDULE_COLS.length).setBackground(AUTO);
  protect_(s.getRange(1, 1, ROWS, SCHEDULE_COLS.length), '現場予定（本部システムが更新・閲覧のみ）');
  return s;
}

function setupMonthly_(ss) {
  var s = sheet_(ss, TABS.monthly);
  s.getRange('A1').setValue('対象月').setFontWeight('bold');
  if (!s.getRange('B1').getValue()) {
    var d = new Date();
    s.getRange('B1').setValue(new Date(d.getFullYear(), d.getMonth(), 1));
  }
  s.getRange('B1').setNumberFormat('yyyy年m月').setBackground(INPUT).setFontSize(14)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().setHelpText('月の1日を入力（例：2026/11/1）').build());
  s.getRange('C1').setValue('← 月を変えると下の表が切り替わります').setFontColor('#666666');
  var R = "'" + TABS.report + "'!";
  var range = '"' + '>="&$B$1, ' + R + 'A:A, "<"&EDATE($B$1,1)';
  // スタッフ別（給与・単価・利益は表示しない）
  s.getRange('A3:D3').setValues([['スタッフ', '出勤日数', '人工数', '残業時間']]).setBackground(GREEN).setFontColor('#fff').setFontWeight('bold');
  var staff = [];
  for (var i = 0; i < 30; i++) {
    var r = 4 + i, m = "'" + TABS.master + "'!A" + (2 + i);
    staff.push([
      '=IF(' + m + '="","",' + m + ')',
      '=IF(A' + r + '="","",COUNTUNIQUEIFS(' + R + 'A:A,' + R + 'B:B,A' + r + ',' + R + 'A:A,' + range + '))',
      '=IF(A' + r + '="","",SUMIFS(' + R + 'E:E,' + R + 'B:B,A' + r + ',' + R + 'A:A,' + range + '))',
      '=IF(A' + r + '="","",SUMIFS(' + R + 'F:F,' + R + 'B:B,A' + r + ',' + R + 'A:A,' + range + '))'
    ]);
  }
  s.getRange(4, 1, 30, 4).setFormulas(staff).setBackground(AUTO);
  // 現場別
  s.getRange('F3:I3').setValues([['現場', '人工数', '稼働人数', '作業日数']]).setBackground(GREEN).setFontColor('#fff').setFontWeight('bold');
  var sites = [];
  for (var j = 0; j < 30; j++) {
    var r2 = 4 + j, m2 = "'" + TABS.master + "'!B" + (2 + j);
    sites.push([
      '=IF(' + m2 + '="","",' + m2 + ')',
      '=IF(F' + r2 + '="","",SUMIFS(' + R + 'E:E,' + R + 'C:C,F' + r2 + ',' + R + 'A:A,' + range + '))',
      '=IF(F' + r2 + '="","",COUNTUNIQUEIFS(' + R + 'B:B,' + R + 'C:C,F' + r2 + ',' + R + 'A:A,' + range + '))',
      '=IF(F' + r2 + '="","",COUNTUNIQUEIFS(' + R + 'A:A,' + R + 'C:C,F' + r2 + ',' + R + 'A:A,' + range + '))'
    ]);
  }
  s.getRange(4, 6, 30, 4).setFormulas(sites).setBackground(AUTO);
  s.setColumnWidth(1, 140); s.setColumnWidth(6, 180);
  s.setFrozenRows(3);
  protect_(s.getRange('A3:I40'), '月間実績の計算式');
  return s;
}

function setupHome_(ss, report, expense, schedule, monthly) {
  var s = sheet_(ss, TABS.home);
  s.clear();
  s.getRange('A1').setValue('ATF FIELD 現場管理').setFontSize(20).setFontWeight('bold').setFontColor(GREEN);
  var link = function (sh, label) { return '=HYPERLINK("#gid=' + sh.getSheetId() + '","▶ ' + label + '")'; };
  s.getRange('A3:A6').setFormulas([[link(report, '作業日報を入力する')], [link(expense, '経費を入力する')], [link(schedule, '現場予定を見る')], [link(monthly, '月間実績を見る')]]).setFontSize(16);
  s.getRange('A8:A14').setValues([
    ['かんたんな使い方'],
    ['1. 作業が終わったら「作業日報」に1行入力します（作業日・氏名・現場名・人工数は必ず入れてください）。'],
    ['2. 氏名・現場名・工種・人工数は、セルを選ぶと出る ▼ から選びます。'],
    ['3. 経費（材料・高速代など）は「経費入力」に入力します。立替したときは支払方法を「スタッフ立替」にします。'],
    ['4. 黄色のマスだけ入力します。灰色のマスは自動で入るので触らないでください。'],
    ['5. 間違えたときはそのまま直してください。本部で確認済みの日報を直した場合は本部に連絡が届きます。'],
    ['6. 行をコピーして貼り付けたときは、本部から連絡が来ることがあります。']
  ]);
  s.getRange('A8').setFontWeight('bold').setFontSize(14);
  s.setColumnWidth(1, 760);
  protect_(s.getRange('A1:A20'), 'ホーム');
  return s;
}

function protect_(range, label) {
  var sheet = range.getSheet();
  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) {
    if (p.getDescription() === PROTECT_TAG + label) p.remove(); // 再実行時は作り直す（重複させない）
  });
  var p = range.protect().setDescription(PROTECT_TAG + label);
  var me = Session.getEffectiveUser();
  p.addEditor(me);
  p.removeEditors(p.getEditors().filter(function (u) { return u.getEmail() !== me.getEmail(); }));
  if (SERVICE_ACCOUNT_EMAIL.indexOf('YOUR-PROJECT') < 0) p.addEditor(SERVICE_ACCOUNT_EMAIL);
  if (p.canDomainEdit()) p.setDomainEdit(false);
}

// 編集されたら、レコードID（自動生成）と作成日時・更新日時を記録する。
// 保護された列に書き込むため、インストール型トリガー（所有者の権限で動く）を使う。
function installTrigger_(ss) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'onFieldEdit') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onFieldEdit').forSpreadsheet(ss).onEdit().create();
}

function onFieldEdit(e) {
  if (!e || !e.range) return;
  var s = e.range.getSheet();
  var name = s.getName();
  var inputCount = name === TABS.report ? 8 : name === TABS.expense ? 9 : 0;
  if (!inputCount) return;
  var first = Math.max(2, e.range.getRow());
  var last = e.range.getLastRow();
  if (last < 2) return;
  var n = last - first + 1;
  var input = s.getRange(first, 1, n, inputCount).getValues();
  var meta = s.getRange(first, inputCount + 1, n, 3).getValues();
  var now = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm:ss');
  var changed = false;
  for (var i = 0; i < n; i++) {
    var filled = input[i].some(function (v) { return v !== '' && v !== null; });
    if (!filled) continue;
    if (!meta[i][0]) { meta[i][0] = Utilities.getUuid(); meta[i][1] = now; }
    meta[i][2] = now;
    changed = true;
  }
  if (changed) s.getRange(first, inputCount + 1, n, 3).setValues(meta);
}
