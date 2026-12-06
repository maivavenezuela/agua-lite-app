-- Agua Lite database foundation v1.0
-- Additive migration: keeps legacy public tables untouched while the new app is migrated.
create extension if not exists pgcrypto;

create or replace function public.al_set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end; $$;

create table if not exists public.al_roles (
  code text primary key,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);
insert into public.al_roles(code,name,description) values
 ('admin','Administrador','Control total del negocio'),
 ('dispatch','Despacho','Clientes, pedidos, asignaciones y operación'),
 ('driver','Conductor','Operación de su camión y sus rutas'),
 ('helper','Ayudante','Apoyo limitado en entregas'),
 ('finance','Finanzas','Cobros, gastos, proveedores y cierres'),
 ('plant_supervisor','Supervisor de planta','Control físico de cargas y devoluciones')
on conflict(code) do nothing;

create table if not exists public.al_user_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role_code text not null references public.al_roles(code),
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key(user_id,role_code)
);

create or replace function public.al_has_role(roles text[])
returns boolean language sql stable security definer set search_path = ''
as $$
 select exists (
   select 1 from public.al_user_roles ur
   where ur.user_id = (select auth.uid()) and ur.role_code = any(roles)
 );
$$;
revoke all on function public.al_has_role(text[]) from public, anon;
grant execute on function public.al_has_role(text[]) to authenticated;

create table if not exists public.al_zones (
 id uuid primary key default gen_random_uuid(),
 name text not null unique,
 active boolean not null default true,
 notes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
insert into public.al_zones(name) values
 ('Santiago Centro'),('Providencia'),('Las Condes'),('Macul'),('Peñalolén'),
 ('La Florida'),('San Ramón'),('San Miguel'),('San Joaquín'),('Estación Central'),
 ('Independencia'),('Recoleta'),('Puente Alto')
on conflict(name) do nothing;

create table if not exists public.al_customers (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 phone text,
 customer_type text not null default 'hogar' check(customer_type in ('hogar','minimarket','empresa','otro')),
 zone_id uuid references public.al_zones(id) on delete set null,
 notes text,
 active boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists al_customers_name_idx on public.al_customers using gin (to_tsvector('simple', coalesce(name,'')));
create index if not exists al_customers_phone_idx on public.al_customers(phone);

create table if not exists public.al_customer_addresses (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 address text not null,
 commune text,
 reference text,
 latitude double precision,
 longitude double precision,
 is_primary boolean not null default false,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 check(latitude is null or latitude between -90 and 90),
 check(longitude is null or longitude between -180 and 180)
);
create index if not exists al_customer_addresses_customer_idx on public.al_customer_addresses(customer_id);

create table if not exists public.al_product_categories (
 id uuid primary key default gen_random_uuid(),
 name text not null unique,
 created_at timestamptz not null default now()
);
insert into public.al_product_categories(name) values ('Agua'),('Hielo'),('Envases'),('Otros') on conflict do nothing;

create table if not exists public.al_products (
 id uuid primary key default gen_random_uuid(),
 sku text unique,
 name text not null,
 category_id uuid references public.al_product_categories(id) on delete restrict,
 unit text not null default 'unidad',
 tracks_stock boolean not null default true,
 returnable_container boolean not null default false,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index if not exists al_products_name_idx on public.al_products(name);

create table if not exists public.al_price_lists (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 customer_type text not null check(customer_type in ('hogar','minimarket','empresa','otro','todos')),
 priority integer not null default 100,
 valid_from date not null default current_date,
 valid_to date,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 check(valid_to is null or valid_to >= valid_from)
);
create table if not exists public.al_price_rules (
 id uuid primary key default gen_random_uuid(),
 price_list_id uuid not null references public.al_price_lists(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 min_quantity integer not null default 1 check(min_quantity > 0),
 max_quantity integer check(max_quantity is null or max_quantity >= min_quantity),
 unit_price numeric(14,0) not null check(unit_price >= 0),
 valid_from date not null default current_date,
 valid_to date,
 created_at timestamptz not null default now(),
 check(valid_to is null or valid_to >= valid_from)
);
create index if not exists al_price_rules_lookup_idx on public.al_price_rules(price_list_id,product_id,min_quantity,max_quantity);

create table if not exists public.al_trucks (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 label text not null,
 plate text,
 operational boolean not null default true,
 status text not null default 'available' check(status in ('available','on_route','maintenance','inactive')),
 notes text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
insert into public.al_trucks(code,label,operational,status) values
 ('CAM-01','Camión Alejandro',true,'available'),
 ('CAM-02','Camión Víctor',true,'available'),
 ('CAM-03','Camión 3',false,'inactive')
on conflict(code) do nothing;

create table if not exists public.al_truck_assignments (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 user_id uuid not null references auth.users(id) on delete restrict,
 assignment_role text not null default 'driver' check(assignment_role in ('driver','helper')),
 starts_at timestamptz not null default now(),
 ends_at timestamptz,
 created_by uuid references auth.users(id) on delete set null,
 check(ends_at is null or ends_at > starts_at)
);
create index if not exists al_truck_assignments_active_idx on public.al_truck_assignments(truck_id,user_id) where ends_at is null;

create table if not exists public.al_inventory_locations (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 name text not null,
 location_type text not null check(location_type in ('plant','truck','other')),
 truck_id uuid unique references public.al_trucks(id) on delete restrict,
 active boolean not null default true,
 created_at timestamptz not null default now(),
 check((location_type='truck') = (truck_id is not null))
);
insert into public.al_inventory_locations(code,name,location_type) values ('PLANT','Planta / Bodega','plant') on conflict(code) do nothing;
insert into public.al_inventory_locations(code,name,location_type,truck_id)
select t.code, t.label, 'truck', t.id from public.al_trucks t
on conflict(code) do nothing;

create table if not exists public.al_stock_movements (
 id uuid primary key default gen_random_uuid(),
 product_id uuid not null references public.al_products(id) on delete restrict,
 from_location_id uuid references public.al_inventory_locations(id) on delete restrict,
 to_location_id uuid references public.al_inventory_locations(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 movement_type text not null check(movement_type in ('opening','purchase','load','sale','return','damage','adjustment','transfer','reversal')),
 reference_type text,
 reference_id uuid,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 check(from_location_id is not null or to_location_id is not null),
 check(from_location_id is null or to_location_id is null or from_location_id <> to_location_id)
);
create index if not exists al_stock_movements_product_date_idx on public.al_stock_movements(product_id,created_at desc);
create index if not exists al_stock_movements_locations_idx on public.al_stock_movements(from_location_id,to_location_id,created_at desc);

create table if not exists public.al_container_types (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 name text not null,
 capacity_liters numeric(6,2),
 active boolean not null default true
);
insert into public.al_container_types(code,name,capacity_liters) values ('BIDON-20','Botellón 20 litros',20),('BIDON-10','Botellón 10 litros',10) on conflict(code) do nothing;

create table if not exists public.al_container_movements (
 id uuid primary key default gen_random_uuid(),
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 from_location_id uuid references public.al_inventory_locations(id) on delete restrict,
 to_location_id uuid references public.al_inventory_locations(id) on delete restrict,
 customer_id uuid references public.al_customers(id) on delete restrict,
 truck_id uuid references public.al_trucks(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 from_state text check(from_state in ('full','empty','damaged','loaned')),
 to_state text check(to_state in ('full','empty','damaged','loaned')),
 movement_type text not null check(movement_type in ('opening','load','delivered','empty_collected','returned_to_plant','damaged','loaned','rented','loan_return','adjustment','reversal')),
 reference_type text,
 reference_id uuid,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 check(from_location_id is not null or to_location_id is not null or customer_id is not null),
 check(from_state is not null or to_state is not null)
);
create index if not exists al_container_movements_type_date_idx on public.al_container_movements(container_type_id,created_at desc);
create index if not exists al_container_movements_truck_idx on public.al_container_movements(truck_id,created_at desc);

create table if not exists public.al_customer_container_loans (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 modality text not null check(modality in ('loan','rental')),
 issued_at timestamptz not null default now(),
 due_at timestamptz,
 returned_quantity integer not null default 0 check(returned_quantity >= 0 and returned_quantity <= quantity),
 status text not null default 'open' check(status in ('open','partial','returned','charged')),
 notes text,
 created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.al_orders (
 id uuid primary key default gen_random_uuid(),
 order_number bigint generated always as identity unique,
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 address_id uuid references public.al_customer_addresses(id) on delete set null,
 requested_for timestamptz,
 channel text not null default 'manual' check(channel in ('manual','phone','whatsapp','recurring','other')),
 status text not null default 'pending' check(status in ('draft','pending','assigned','on_route','partially_delivered','delivered','cancelled','not_delivered')),
 subtotal numeric(14,0) not null default 0 check(subtotal >= 0),
 discount numeric(14,0) not null default 0 check(discount >= 0),
 total numeric(14,0) not null default 0 check(total >= 0),
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(total = greatest(0,subtotal-discount))
);
create index if not exists al_orders_customer_date_idx on public.al_orders(customer_id,created_at desc);
create index if not exists al_orders_status_date_idx on public.al_orders(status,requested_for);

create table if not exists public.al_order_items (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.al_orders(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 unit_price numeric(14,0) not null check(unit_price >= 0),
 discount numeric(14,0) not null default 0 check(discount >= 0),
 line_total numeric(14,0) not null check(line_total >= 0),
 created_at timestamptz not null default now(),
 check(line_total = greatest(0,quantity*unit_price-discount))
);
create index if not exists al_order_items_order_idx on public.al_order_items(order_id);

create table if not exists public.al_order_events (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.al_orders(id) on delete restrict,
 from_status text,
 to_status text not null,
 reason text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);

create table if not exists public.al_routes (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 route_date date not null default current_date,
 status text not null default 'planned' check(status in ('planned','loading','on_route','closed','cancelled')),
 driver_id uuid references auth.users(id) on delete set null,
 helper_id uuid references auth.users(id) on delete set null,
 started_at timestamptz,
 closed_at timestamptz,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);
create index if not exists al_routes_truck_date_idx on public.al_routes(truck_id,route_date desc);

create table if not exists public.al_route_orders (
 route_id uuid not null references public.al_routes(id) on delete restrict,
 order_id uuid not null references public.al_orders(id) on delete restrict,
 stop_order integer not null default 0,
 assigned_at timestamptz not null default now(),
 primary key(route_id,order_id),
 unique(order_id)
);

create table if not exists public.al_deliveries (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.al_orders(id) on delete restrict,
 route_id uuid references public.al_routes(id) on delete restrict,
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 status text not null check(status in ('complete','partial','failed')),
 delivered_at timestamptz not null default now(),
 reason text,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 idempotency_key text unique
);
create index if not exists al_deliveries_order_idx on public.al_deliveries(order_id,delivered_at desc);

create table if not exists public.al_delivery_items (
 id uuid primary key default gen_random_uuid(),
 delivery_id uuid not null references public.al_deliveries(id) on delete restrict,
 order_item_id uuid references public.al_order_items(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 quantity_delivered integer not null default 0 check(quantity_delivered >= 0),
 quantity_failed integer not null default 0 check(quantity_failed >= 0),
 check(quantity_delivered + quantity_failed > 0)
);

create table if not exists public.al_delivery_containers (
 id uuid primary key default gen_random_uuid(),
 delivery_id uuid not null references public.al_deliveries(id) on delete restrict,
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 full_delivered integer not null default 0 check(full_delivered >= 0),
 empty_collected integer not null default 0 check(empty_collected >= 0),
 damaged_collected integer not null default 0 check(damaged_collected >= 0),
 damaged_delivered integer not null default 0 check(damaged_delivered >= 0)
);

create table if not exists public.al_customer_charges (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 order_id uuid references public.al_orders(id) on delete restrict,
 delivery_id uuid references public.al_deliveries(id) on delete restrict,
 description text not null,
 amount numeric(14,0) not null check(amount > 0),
 charged_at timestamptz not null default now(),
 created_by uuid references auth.users(id) on delete set null
);
create index if not exists al_customer_charges_customer_date_idx on public.al_customer_charges(customer_id,charged_at desc);

create table if not exists public.al_customer_payments (
 id uuid primary key default gen_random_uuid(),
 customer_id uuid not null references public.al_customers(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 method text not null check(method in ('cash','bank_transfer','other')),
 received_at timestamptz not null default now(),
 truck_id uuid references public.al_trucks(id) on delete restrict,
 reference text,
 notes text,
 received_by uuid references auth.users(id) on delete set null,
 idempotency_key text unique
);
create index if not exists al_customer_payments_customer_date_idx on public.al_customer_payments(customer_id,received_at desc);

create table if not exists public.al_payment_allocations (
 id uuid primary key default gen_random_uuid(),
 payment_id uuid not null references public.al_customer_payments(id) on delete restrict,
 charge_id uuid not null references public.al_customer_charges(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 unique(payment_id,charge_id)
);

create table if not exists public.al_cash_movements (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid references public.al_trucks(id) on delete restrict,
 movement_type text not null check(movement_type in ('customer_payment','expense','supplier_payment','obligation_payment','cash_handover','adjustment')),
 direction text not null check(direction in ('in','out')),
 amount numeric(14,0) not null check(amount > 0),
 method text not null check(method in ('cash','bank_transfer','other')),
 reference_type text,
 reference_id uuid,
 notes text,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 idempotency_key text unique
);
create index if not exists al_cash_movements_truck_date_idx on public.al_cash_movements(truck_id,created_at desc);

create table if not exists public.al_expense_categories (
 id uuid primary key default gen_random_uuid(),
 code text not null unique,
 name text not null,
 expense_class text not null default 'operational' check(expense_class in ('operational','financial','capital','other')),
 active boolean not null default true
);
insert into public.al_expense_categories(code,name,expense_class) values
 ('rent','Arriendo','operational'),
 ('truck_credit','Crédito de camiones','financial'),
 ('fuel','Combustible','operational'),
 ('maintenance','Mantenimiento y reparaciones','operational'),
 ('payroll','Sueldos y pagos al personal','operational'),
 ('utilities','Electricidad y agua de planta','operational'),
 ('materials','Etiquetas, sellos y materiales','operational'),
 ('route_food','Alimentación durante las rutas','operational'),
 ('other','Otros gastos','other')
on conflict(code) do nothing;

create table if not exists public.al_expenses (
 id uuid primary key default gen_random_uuid(),
 category_id uuid not null references public.al_expense_categories(id) on delete restrict,
 truck_id uuid references public.al_trucks(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 expense_date timestamptz not null default now(),
 description text not null,
 payment_method text check(payment_method in ('cash','bank_transfer','other')),
 paid boolean not null default true,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 idempotency_key text unique
);
create index if not exists al_expenses_date_idx on public.al_expenses(expense_date desc);

create table if not exists public.al_suppliers (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 phone text,
 tax_id text,
 notes text,
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.al_purchases (
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null references public.al_suppliers(id) on delete restrict,
 purchased_at timestamptz not null default now(),
 due_at timestamptz,
 status text not null default 'pending' check(status in ('pending','partially_paid','paid','cancelled')),
 total numeric(14,0) not null default 0 check(total >= 0),
 notes text,
 created_by uuid references auth.users(id) on delete set null
);
create table if not exists public.al_purchase_items (
 id uuid primary key default gen_random_uuid(),
 purchase_id uuid not null references public.al_purchases(id) on delete restrict,
 product_id uuid not null references public.al_products(id) on delete restrict,
 quantity integer not null check(quantity > 0),
 unit_cost numeric(14,0) not null check(unit_cost >= 0),
 line_total numeric(14,0) not null check(line_total = quantity*unit_cost)
);
create table if not exists public.al_supplier_payments (
 id uuid primary key default gen_random_uuid(),
 supplier_id uuid not null references public.al_suppliers(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 paid_at timestamptz not null default now(),
 method text not null check(method in ('cash','bank_transfer','other')),
 reference text,
 created_by uuid references auth.users(id) on delete set null,
 idempotency_key text unique
);
create table if not exists public.al_supplier_payment_allocations (
 id uuid primary key default gen_random_uuid(),
 supplier_payment_id uuid not null references public.al_supplier_payments(id) on delete restrict,
 purchase_id uuid not null references public.al_purchases(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 unique(supplier_payment_id,purchase_id)
);

create table if not exists public.al_obligations (
 id uuid primary key default gen_random_uuid(),
 obligation_type text not null check(obligation_type in ('truck_finance','rent','other')),
 truck_id uuid references public.al_trucks(id) on delete restrict,
 creditor_name text,
 description text not null,
 original_amount numeric(14,0) check(original_amount is null or original_amount >= 0),
 start_date date,
 end_date date,
 periodicity text check(periodicity in ('weekly','monthly','quarterly','other')),
 active boolean not null default true,
 created_at timestamptz not null default now()
);
create table if not exists public.al_obligation_installments (
 id uuid primary key default gen_random_uuid(),
 obligation_id uuid not null references public.al_obligations(id) on delete restrict,
 installment_number integer not null check(installment_number > 0),
 due_date date not null,
 amount numeric(14,0) not null check(amount > 0),
 status text not null default 'pending' check(status in ('pending','partial','paid','overdue')),
 unique(obligation_id,installment_number)
);
create table if not exists public.al_obligation_payments (
 id uuid primary key default gen_random_uuid(),
 installment_id uuid not null references public.al_obligation_installments(id) on delete restrict,
 amount numeric(14,0) not null check(amount > 0),
 paid_at timestamptz not null default now(),
 method text not null check(method in ('cash','bank_transfer','other')),
 reference text,
 created_by uuid references auth.users(id) on delete set null
);

create table if not exists public.al_truck_closings (
 id uuid primary key default gen_random_uuid(),
 truck_id uuid not null references public.al_trucks(id) on delete restrict,
 route_id uuid references public.al_routes(id) on delete restrict,
 closing_date date not null,
 prepared_by uuid references auth.users(id) on delete set null,
 reviewed_by uuid references auth.users(id) on delete set null,
 expected_cash numeric(14,0) not null default 0 check(expected_cash >= 0),
 declared_cash numeric(14,0) not null default 0 check(declared_cash >= 0),
 cash_difference numeric(14,0) generated always as (declared_cash-expected_cash) stored,
 status text not null default 'draft' check(status in ('draft','submitted','approved','reopened')),
 notes text,
 created_at timestamptz not null default now(),
 approved_at timestamptz,
 unique(truck_id,closing_date)
);
create table if not exists public.al_closing_container_counts (
 id uuid primary key default gen_random_uuid(),
 closing_id uuid not null references public.al_truck_closings(id) on delete restrict,
 container_type_id uuid not null references public.al_container_types(id) on delete restrict,
 full_returned integer not null default 0 check(full_returned >= 0),
 empty_returned integer not null default 0 check(empty_returned >= 0),
 damaged_returned integer not null default 0 check(damaged_returned >= 0),
 empty_collected integer not null default 0 check(empty_collected >= 0),
 unique(closing_id,container_type_id)
);

create table if not exists public.al_audit_events (
 id bigint generated always as identity primary key,
 actor_id uuid references auth.users(id) on delete set null,
 action text not null,
 entity_table text not null,
 entity_id uuid,
 reason text,
 before_data jsonb,
 after_data jsonb,
 created_at timestamptz not null default now()
);
create index if not exists al_audit_events_entity_idx on public.al_audit_events(entity_table,entity_id,created_at desc);

create table if not exists public.al_attachments (
 id uuid primary key default gen_random_uuid(),
 bucket text not null default 'agua-lite-private',
 object_path text not null unique,
 entity_table text not null,
 entity_id uuid not null,
 uploaded_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now()
);

-- Timestamp maintenance
do $$
declare t text;
begin
 foreach t in array array['al_zones','al_customers','al_products','al_trucks','al_orders'] loop
  execute format('drop trigger if exists %I on public.%I', t||'_updated_at', t);
  execute format('create trigger %I before update on public.%I for each row execute function public.al_set_updated_at()', t||'_updated_at', t);
 end loop;
end $$;

-- RLS: deny-by-default, admin/dispatch/finance access. Driver-facing access is added via scoped RPCs.
do $$
declare t text;
begin
 foreach t in array array[
 'al_user_roles','al_zones','al_customers','al_customer_addresses','al_product_categories','al_products',
 'al_price_lists','al_price_rules','al_trucks','al_truck_assignments','al_inventory_locations',
 'al_stock_movements','al_container_types','al_container_movements','al_customer_container_loans',
 'al_orders','al_order_items','al_order_events','al_routes','al_route_orders','al_deliveries',
 'al_delivery_items','al_delivery_containers','al_customer_charges','al_customer_payments',
 'al_payment_allocations','al_cash_movements','al_expense_categories','al_expenses','al_suppliers',
 'al_purchases','al_purchase_items','al_supplier_payments','al_supplier_payment_allocations',
 'al_obligations','al_obligation_installments','al_obligation_payments','al_truck_closings',
 'al_closing_container_counts','al_audit_events','al_attachments'
 ] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('drop policy if exists staff_select on public.%I',t);
  execute format('create policy staff_select on public.%I for select to authenticated using (public.al_has_role(array[''admin'',''dispatch'',''finance'',''plant_supervisor'']))',t);
  execute format('drop policy if exists admin_manage on public.%I',t);
  execute format('create policy admin_manage on public.%I for all to authenticated using (public.al_has_role(array[''admin''])) with check (public.al_has_role(array[''admin'']))',t);
 end loop;
end $$;

-- Product and price catalog: only confirmed prices are seeded. Unresolved min/max brackets remain configurable.
with cat as (select id,name from public.al_product_categories)
insert into public.al_products(sku,name,category_id,unit,tracks_stock,returnable_container)
values
 ('AG-REC-20','Recarga de agua 20 litros',(select id from cat where name='Agua'),'unidad',true,true),
 ('AG-REC-10','Recarga de agua 10 litros',(select id from cat where name='Agua'),'unidad',true,true),
 ('AG-DES-10','Agua desechable 10 litros',(select id from cat where name='Agua'),'unidad',true,false),
 ('AG-DES-05','Agua desechable 5 litros',(select id from cat where name='Agua'),'unidad',true,false),
 ('HI-GOU-01','Hielo gourmet 1 kg',(select id from cat where name='Hielo'),'paquete',true,false),
 ('HI-TRA-01','Hielo tradicional 1 kg',(select id from cat where name='Hielo'),'paquete',true,false),
 ('HI-TRA-02','Hielo tradicional 2 kg',(select id from cat where name='Hielo'),'paquete',true,false),
 ('ENV-20','Botellón nuevo 20 litros',(select id from cat where name='Envases'),'unidad',true,false),
 ('ENV-10','Botellón nuevo 10 litros',(select id from cat where name='Envases'),'unidad',true,false)
on conflict(sku) do nothing;

insert into public.al_price_lists(name,customer_type,priority) values
 ('Tarifa hogar','hogar',10),('Tarifa minimarket','minimarket',10),('Tarifa mayorista','empresa',20)
on conflict do nothing;

-- Home prices and confirmed wholesale quantity thresholds.
insert into public.al_price_rules(price_list_id,product_id,min_quantity,max_quantity,unit_price)
select pl.id,p.id,x.min_q,x.max_q,x.price
from (values
 ('Tarifa hogar','AG-REC-20',1,4,2500::numeric),
 ('Tarifa hogar','AG-REC-20',5,null,2000::numeric),
 ('Tarifa hogar','AG-REC-10',1,null,1500::numeric),
 ('Tarifa hogar','AG-DES-10',1,null,2000::numeric),
 ('Tarifa hogar','AG-DES-05',1,null,1500::numeric),
 ('Tarifa mayorista','AG-DES-05',1,null,900::numeric),
 ('Tarifa mayorista','HI-GOU-01',20,null,400::numeric),
 ('Tarifa mayorista','HI-TRA-01',20,null,350::numeric),
 ('Tarifa mayorista','HI-TRA-02',10,null,700::numeric),
 ('Tarifa hogar','ENV-20',1,null,2500::numeric),
 ('Tarifa hogar','ENV-10',1,null,2200::numeric)
) as x(list_name,sku,min_q,max_q,price)
join public.al_price_lists pl on pl.name=x.list_name
join public.al_products p on p.sku=x.sku
where not exists (
 select 1 from public.al_price_rules r where r.price_list_id=pl.id and r.product_id=p.id and r.min_quantity=x.min_q
);

-- API grants are explicit; RLS remains the access boundary.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
