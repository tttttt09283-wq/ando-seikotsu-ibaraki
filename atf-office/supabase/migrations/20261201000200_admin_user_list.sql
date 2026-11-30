-- 管理者だけが利用者のメールアドレス一覧を見られる関数（auth.users を直接読ませない）
create or replace function app.user_emails() returns table (id uuid, email text) language sql stable security definer set search_path = public, auth as $$
  select u.id, u.email::text from auth.users u join public.profiles p on p.id = u.id where app.is_admin()
$$;
revoke all on function app.user_emails() from public;
grant execute on function app.user_emails() to authenticated;
