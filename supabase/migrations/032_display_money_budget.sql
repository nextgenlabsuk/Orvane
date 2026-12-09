-- Hivora — Migration 032: Money on the kitchen display also keeps the budget total (0.59.0), so the display can say
-- "£220.00 below your plan of £684.70" (plan = Money in − the whole budget). NOT applied automatically: Luke types "Deploy" first.
-- Only change: money_display_put() keeps one more number, 'budget'. Grants from 030 stay as they are.

create or replace function public.money_display_put(p_figures jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text; f jsonb := '{}'::jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if jsonb_typeof(p_figures) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_figures'); end if;
  foreach k in array array['in', 'bills', 'spending', 'left', 'spare', 'toCome', 'budget'] loop
    if p_figures ? k and jsonb_typeof(p_figures -> k) = 'number' and abs((p_figures ->> k)::numeric) <= 99999999 then f := f || jsonb_build_object(k, trunc((p_figures ->> k)::numeric)); end if;
  end loop;
  if p_figures ? 'from' and (p_figures ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('from', p_figures ->> 'from'); end if;
  if p_figures ? 'to'   and (p_figures ->> 'to')   ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('to', p_figures ->> 'to'); end if;
  update public.display_money set figures = f, updated_at = now() where owner_id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  return jsonb_build_object('ok', true);
end;
$$;
