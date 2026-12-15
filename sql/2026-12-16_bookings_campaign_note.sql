-- 企画の特典（クリスマスプレゼントなど）で予約したときに、使う特典を予約に残す。
-- 例：「🎁 クリスマスプレゼント（KRAA-BBBB）：EMS 1回無料＋骨格矯正 1回お試し（＋30分）」
-- 足した施術時間は既存の duration に入る。列を足すだけで、既存の予約・権限は変えない。
alter table public.bookings add column if not exists campaign_note text;
comment on column public.bookings.campaign_note is '企画の特典で予約したとき：企画名・確認コード・使う特典・足した時間';
