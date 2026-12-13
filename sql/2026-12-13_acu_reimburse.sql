-- 鍼灸保険の償還払い（適用済み 2026-12-13）
-- 償還払い＝患者様が窓口で全額を払い、あとで患者様ご自身が保険者に請求する方法（院からは保険請求しない）
-- patient_marks.acu_reimburse：この方は償還払い（カレンダー・カルテで色と印を付ける）
-- payments.acu_reimburse：この会計の鍼灸は償還払い（窓口の金額は設定の料金。保険請求の見込みに数えない）
alter table public.patient_marks add column if not exists acu_reimburse boolean not null default false;
alter table public.payments add column if not exists acu_reimburse boolean not null default false;
