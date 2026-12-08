-- Hivora — Migration 028: remove shopping items from the Kitchen Display. NOT applied automatically: Luke types "Deploy" first.
--
--   display_remove_shopping(token, owner, id)   remove one item the display can see
--   display_clear_got(token)                    remove every item already ticked as got (that the display can see)
-- Removing works exactly like removing in the app: the row is marked deleted (deleted_at), so every phone drops it on its next sync.
-- Premium rules as in 027. Reverse with supabase/migrations/028_kitchen_display_remove_shopping_ROLLBACK.sql.example.

create or replace function public.display_remove_shopping(p_token text, p_owner uuid, p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; n int;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  update public.shopping_items set deleted_at = now(), updated_at = now()
   where user_id = p_owner and id = p_id and deleted_at is null
     and (user_id = f.owner_id or (f.cid is not null and circle_id = f.cid));
  get diagnostics n = row_count;
  return case when n = 1 then jsonb_build_object('ok', true) else jsonb_build_object('ok', false, 'error', 'not_found') end;
end;
$$;

create or replace function public.display_clear_got(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare f record; n int;
begin
  select * into f from public.dm_display_for(p_token);
  if f.device_id is null then return jsonb_build_object('ok', false, 'error', 'not_paired'); end if;
  if not public.is_premium(f.owner_id) then return jsonb_build_object('ok', false, 'error', 'not_premium'); end if;
  update public.shopping_items set deleted_at = now(), updated_at = now()
   where checked and deleted_at is null
     and (user_id = f.owner_id or (f.cid is not null and circle_id = f.cid));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end;
$$;

revoke all on function public.display_remove_shopping(text, uuid, uuid), public.display_clear_got(text) from public;
grant execute on function public.display_remove_shopping(text, uuid, uuid), public.display_clear_got(text) to anon, authenticated;
