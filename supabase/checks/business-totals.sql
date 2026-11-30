-- Jalankan pada salinan staging dengan hak baca seluruh workspace.
-- Bandingkan hasil pada snapshot dengan titik waktu yang sama.
begin transaction isolation level repeatable read read only;
set local time zone 'UTC';

select user_id,
  count(*) as hat_rows,
  count(*) filter (where status = 'SOLD') as sale_rows,
  coalesce(sum(stock_quantity) filter (where status = 'AVAILABLE'), 0) as available_units,
  coalesce(sum(cost_price::bigint * stock_quantity) filter (where status = 'AVAILABLE'), 0) as inventory_cost,
  coalesce(sum(sold_price) filter (where status = 'SOLD'), 0) as revenue,
  coalesce(sum(cost_price) filter (where status = 'SOLD'), 0) as cost_of_sales,
  coalesce(sum(coalesce(sold_price, 0)::bigint - cost_price) filter (where status = 'SOLD'), 0) as gross_profit,
  count(*) filter (where status = 'SOLD' and inventory_hat_id is null) as unlinked_sales
from public.hats group by user_id order by user_id;

select user_id, type, count(*) as records, sum(amount) as amount
from public.expenses group by user_id, type order by user_id, type;

select workspace_owner_id, count(*) as profiles from public.user_profiles
group by workspace_owner_id order by workspace_owner_id;
commit;
