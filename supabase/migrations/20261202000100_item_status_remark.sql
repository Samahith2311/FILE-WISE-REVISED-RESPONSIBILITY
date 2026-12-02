-- A short remark on one checklist item in one period, shown under the item's row.
-- Nullable: no remark is null. Nothing existing changes; the Partial status value
-- stays valid for rows that already hold it.
alter table public.item_status
  add column remark text check (remark is null or char_length(remark) between 1 and 500);

-- A remark can be saved before the item has a status. The app then upserts only
-- item_id, ay, sem and remark: a new row takes this default (what a missing row
-- already means), and an existing row keeps its status.
alter table public.item_status alter column status set default 'not_completed';

-- Logs a status change as before, and a remark change as its own row. The wording
-- matches LocalRepo (setStatus and setItemRemark); keep them in step. A row inserted
-- only to hold a remark logs the remark, not a "Marked ... Not completed" line.
create or replace function private.log_item_status()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_label text;
  v_code text;
  v_file_id text;
  v_status boolean;
  v_remark boolean;
begin
  if private.skip_log() then
    return null;
  end if;
  if tg_op = 'INSERT' then
    v_status := new.remark is null;
    v_remark := new.remark is not null;
  else
    v_status := new.status is distinct from old.status;
    v_remark := new.remark is distinct from old.remark;
  end if;
  if not (v_status or v_remark) then
    return null;
  end if;
  select i.label, f.code, f.id into v_label, v_code, v_file_id
  from public.checklist_items i join public.files f on f.id = i.file_id
  where i.id = new.item_id;
  if v_status then
    perform private.log_activity(
      format('Marked "%s" in %s as %s (%s %s)', v_label, v_code,
        -- STATUS_LABELS in src/lib/scoring.ts; Partial is only on older rows.
        case new.status when 'completed' then 'Completed' when 'partial' then 'Partial'
          when 'not_completed' then 'Not completed' else 'N/A' end,
        new.ay, new.sem),
      v_file_id, '{}');
  end if;
  if v_remark then
    perform private.log_activity(
      format('%s remark on "%s" in %s (%s %s)',
        case when new.remark is null then 'Removed' else 'Edited' end, v_label, v_code, new.ay, new.sem),
      v_file_id, '{}');
  end if;
  return null;
end;
$$;

revoke execute on function private.log_item_status() from public, anon;

notify pgrst, 'reload schema';
