create or replace view public.al_customer_balances as
select
 c.id as customer_id,
 c.name,
 coalesce(ch.charged,0::numeric) as total_charged,
 coalesce(pa.paid,0::numeric) as total_paid,
 coalesce(ch.charged,0::numeric)-coalesce(pa.paid,0::numeric)-coalesce(pt.pending,0::numeric) as balance,
 coalesce(pt.pending,0::numeric) as pending_transfer
from public.al_customers c
left join (
 select customer_id,sum(amount) as charged
 from public.al_customer_charges group by customer_id
) ch on ch.customer_id=c.id
left join (
 select p.customer_id,sum(a.amount) as paid
 from public.al_payment_allocations a
 join public.al_customer_payments p on p.id=a.payment_id
 group by p.customer_id
) pa on pa.customer_id=c.id
left join (
 select s.customer_id,sum(rp.amount) as pending
 from public.al_route_sale_payments rp
 join public.al_route_sales s on s.id=rp.sale_id
 where rp.status='pending' and rp.method='bank_transfer'
 group by s.customer_id
) pt on pt.customer_id=c.id;
