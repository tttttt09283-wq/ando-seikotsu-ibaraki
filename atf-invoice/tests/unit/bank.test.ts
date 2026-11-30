import { describe, it, expect } from "vitest";
import iconv from "iconv-lite";
import { decodeCsv, parseCsvRows, guessMapping, mapRows, normalizePayer, dedupeKeys, findCandidates, parseBankDate, MUFG_HEADER_GUESS } from "@/lib/bank-csv";

const csv = [
  MUFG_HEADER_GUESS.join(","),
  '2026/12/25,振込,ｼﾛﾓﾄｾﾂﾋﾞ(ｶ,,"80,317","1,080,317",,,入金',
  "2026/12/25,振込,ｼﾛﾓﾄｾﾂﾋﾞ(ｶ,,79987,1160304,,,入金",
  "2026/12/26,口座振替,ﾃﾞﾝｷﾀﾞｲ,5000,,1155304,,,出金",
].join("\r\n");

describe("文字コード判定", () => {
  it("Shift-JIS / CP932", () => {
    const r = decodeCsv(iconv.encode(csv, "cp932"));
    expect(r.encoding).toBe("SHIFT_JIS");
    expect(r.text).toContain("ｼﾛﾓﾄｾﾂﾋﾞ");
  });
  it("UTF-8 BOM と UTF-8", () => {
    expect(decodeCsv(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(csv)])).encoding).toBe("UTF-8-BOM");
    expect(decodeCsv(Buffer.from(csv)).encoding).toBe("UTF-8");
  });
});

describe("CSVの読み取り", () => {
  it("三菱UFJ想定ヘッダーの列を推測し、行を読み取る", () => {
    const rows = parseCsvRows(csv);
    const map = guessMapping(rows[0]);
    expect(map.txDate).toBe(0);
    expect(map.deposit).toBe(4);
    expect(map.withdrawal).toBe(3);
    expect(map.balance).toBe(5);
    const parsed = mapRows(rows, map, true);
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({ txDate: "2026-12-25", deposit: 80317, balance: 1080317 });
    expect(parsed[2].withdrawal).toBe(5000);
  });
  it("日付の形式", () => {
    expect(parseBankDate("R8.11.30")).toBe("2026-11-30");
    expect(parseBankDate("20261130")).toBe("2026-11-30");
    expect(parseBankDate("2026年11月30日")).toBe("2026-11-30");
    expect(parseBankDate("2026/02/30")).toBeNull();
  });
});

describe("振込人名の正規化", () => {
  it("半角カナ・法人略称・空白・ひらがな", () => {
    expect(normalizePayer("ｼﾛﾓﾄｾﾂﾋﾞ(ｶ")).toBe("シロモトセツビ");
    expect(normalizePayer("カ）シロモト　セツビ")).toBe("シロモトセツビ");
    expect(normalizePayer("しろもとせつび")).toBe("シロモトセツビ");
  });
});

describe("重複判定キー", () => {
  it("同日・同額・同一振込人でも残高が違えば別の取引", () => {
    const rows = [
      { rowIndex: 1, txDate: "2026-12-25", valueDate: null, payerName: "A", description: "", deposit: 1000, withdrawal: 0, balance: 1000, bankTxId: null },
      { rowIndex: 2, txDate: "2026-12-25", valueDate: null, payerName: "A", description: "", deposit: 1000, withdrawal: 0, balance: 2000, bankTxId: null },
    ];
    const k = dedupeKeys(rows, "acc");
    expect(k[0]).not.toBe(k[1]);
    expect(dedupeKeys(rows, "acc")).toEqual(k); // 再取込なら同じキー
  });
  it("残高がなく完全に同じ行が2つあっても両方を残す", () => {
    const r = { rowIndex: 1, txDate: "2026-12-25", valueDate: null, payerName: "A", description: "", deposit: 1000, withdrawal: 0, balance: null, bankTxId: null };
    const k = dedupeKeys([r, { ...r, rowIndex: 2 }], "acc");
    expect(new Set(k).size).toBe(2);
  });
});

describe("照合候補", () => {
  const customers = [{ customerId: 1, names: [normalizePayer("シロモトセツビ"), normalizePayer("城本設備")] }];
  const inv = (id: number, outstanding: number, dueDate = "2026-12-31") => ({ id, invoiceNumber: `INV-202611-000${id}`, customerId: 1, customerName: "城本設備", outstanding, dueDate, issueDate: "2026-11-30" });
  it("金額・名前一致は一致候補（自動確定はしない）", () => {
    const r = findCandidates({ deposit: 80317, payerName: "ｼﾛﾓﾄｾﾂﾋﾞ(ｶ", description: "", txDate: "2026-12-25" }, [inv(1, 80317)], customers);
    expect(r.kind).toBe("EXACT");
  });
  it("振込手数料差引候補", () => {
    const r = findCandidates({ deposit: 79987, payerName: "ｼﾛﾓﾄｾﾂﾋﾞ(ｶ", description: "", txDate: "2026-12-25" }, [inv(1, 80317)], customers);
    expect(r.kind).toBe("FEE_DEDUCTED");
    expect(r.candidates[0].fee).toBe(330);
  });
  it("合算入金候補", () => {
    const r = findCandidates({ deposit: 150000, payerName: "ｼﾛﾓﾄｾﾂﾋﾞ", description: "", txDate: "2026-12-25" }, [inv(1, 100000), inv(2, 50000), inv(3, 77777)], customers);
    expect(r.candidates[0].kind).toBe("COMBINED");
    expect(r.candidates[0].invoiceIds.sort()).toEqual([1, 2]);
  });
  it("照合不可", () => {
    const r = findCandidates({ deposit: 12345, payerName: "ﾀﾅｶ", description: "", txDate: "2026-12-25" }, [inv(1, 80317)], customers);
    expect(r.kind).toBe("NONE");
  });
  it("同額の請求書が複数ある場合は複数候補", () => {
    const r = findCandidates({ deposit: 80317, payerName: "ｼﾛﾓﾄｾﾂﾋﾞ", description: "", txDate: "2026-12-25" }, [inv(1, 80317), inv(2, 80317)], customers);
    expect(r.kind).toBe("MULTIPLE");
  });
});
