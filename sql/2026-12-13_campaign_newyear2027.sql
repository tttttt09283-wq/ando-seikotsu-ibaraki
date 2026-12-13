-- イベント企画：2027 お正月 運だめし（/omikuji/院コード）を記録できるようにする（campaigns に1行足すだけ）
insert into public.campaigns (id, name, start_date, end_date, page_path, notes)
values ('newyear2027', '2027 お正月 運だめし', '2026-12-13', '2027-02-28', '/omikuji',
        'ルーレットで運勢を引き、運勢ごとの3つの特典から1つ選ぶ。LINEで予約へ誘導。')
on conflict (id) do nothing;
