-- 002: one table per kind of record. After this, every business record is loaded from these tables.
-- server/tables.js maps each column to the field the app uses. sort_order keeps each list in the app's order,
-- and extra keeps any field that has no column yet, so nothing is ever lost.
-- Foreign keys are checked at COMMIT (deferrable), so one save can insert parents and children in any order.

create table projects (
  id                        text primary key,
  sort_order                integer not null,
  name                      text not null,
  location                  text,
  authority                 text,
  start_date                date,
  end_date                  date,
  cost_budget               numeric(16, 2),
  status                    text not null check (status in ('Land', 'Approval', 'Construction', 'Handover', 'Closed')),
  created_at                timestamptz,
  closed_at                 timestamptz,
  land_mouza                text,
  land_dag_no               text,
  land_khatian_no           text,
  land_area_katha           numeric(10, 2),
  land_developer_share      numeric(5, 2),
  land_signing_money        numeric(16, 2),
  land_monthly_rent         numeric(16, 2),
  land_agreement_date       date,
  land_deed_no              text,
  building_storeys          integer,
  building_basements        integer,
  building_parking_slots    integer,
  rate_per_sft              numeric(12, 2),
  parking_price             numeric(16, 2),
  utility_charge            numeric(16, 2),
  occupancy_certificate_no  text,
  occupancy_date            date,
  association_name          text,
  association_president     text,
  association_date          date,
  extra                     jsonb
);

create table landowners (
  id          text primary key,
  project_id  text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order  integer not null,
  name        text,
  nid         text,
  phone       text,
  extra       jsonb
);

create table building_types (
  project_id  text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order  integer not null,
  code        text,
  size_sft    numeric(10, 2),
  beds        integer,
  extra       jsonb,
  primary key (project_id, sort_order)
);

create table permits (
  id            text primary key,
  project_id    text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order    integer not null,
  type          text,
  ref_no        text,
  submitted_at  date,
  fee           numeric(16, 2),
  status        text,
  decided_on    date,
  extra         jsonb
);

create table units (
  id                    text primary key,
  project_id            text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order            integer not null,
  label                 text,
  floor                 integer,
  type                  text,
  size_sft              numeric(10, 2),
  beds                  integer,
  owner                 text,
  status                text,
  handover_date         date,
  handover_received_by  text,
  handover_letter_no    text,
  extra                 jsonb
);

create table milestones (
  id          text primary key,
  project_id  text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order  integer not null,
  name        text,
  quantity    numeric(14, 2),
  unit        text,
  start_date  date,
  end_date    date,
  extra       jsonb
);

create table drawings (
  id            text primary key,
  project_id    text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order    integer not null,
  milestone_id  text references milestones (id) deferrable initially deferred,
  reference     text,
  revision      text,
  title         text,
  url           text,
  approved      boolean,
  superseded    boolean,
  extra         jsonb
);

create table site_logs (
  id                 text primary key,
  project_id         text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order         integer not null,
  milestone_id       text references milestones (id) deferrable initially deferred,
  quantity           numeric(14, 2),
  date               date,
  notes              text,
  labour             integer,
  weather            text,
  blocker            text,
  drawing_id         text,
  drawing_reference  text,
  at                 timestamptz,
  extra              jsonb
);

create table rfis (
  id                 text primary key,
  project_id         text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order         integer not null,
  site_log_id        text references site_logs (id) deferrable initially deferred,
  milestone_id       text references milestones (id) deferrable initially deferred,
  question           text,
  drawing_reference  text,
  response           text,
  at                 timestamptz,
  extra              jsonb
);

create table budget_changes (
  id          text primary key,
  project_id  text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order  integer not null,
  title       text,
  reason      text,
  amount      numeric(16, 2),
  rfi_id      text,
  status      text,
  at          timestamptz,
  decided_at  timestamptz,
  extra       jsonb
);

create table material_requests (
  id            text primary key,
  project_id    text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order    integer not null,
  milestone_id  text references milestones (id) deferrable initially deferred,
  item          text,
  quantity      numeric(14, 2),
  unit          text,
  status        text,
  at            timestamptz,
  extra         jsonb
);

create table purchase_orders (
  id           text primary key,
  project_id   text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order   integer not null,
  request_id   text references material_requests (id) deferrable initially deferred,
  item         text,
  quantity     numeric(14, 2),
  unit         text,
  supplier     text,
  rate         numeric(16, 2),
  expected     date,
  status       text,
  received_at  timestamptz,
  extra        jsonb
);

create table defects (
  id           text primary key,
  project_id   text not null references projects (id) on delete cascade deferrable initially deferred,
  sort_order   integer not null,
  description  text,
  unit_id      text,
  resolved_at  timestamptz,
  extra        jsonb
);

create table customers (
  id          text primary key,
  sort_order  integer not null,
  name        text not null,
  phone       text,
  nid         text,
  email       text,
  address     text,
  created_at  timestamptz,
  extra       jsonb
);

create table sales (
  id                    text primary key,
  sort_order            integer not null,
  no                    text,
  project_id            text not null references projects (id) deferrable initially deferred,
  unit_id               text not null references units (id) deferrable initially deferred,
  customer_id           text not null references customers (id) deferrable initially deferred,
  date                  date,
  rate                  numeric(12, 2),
  parking               integer,
  utility               numeric(16, 2),
  discount              numeric(16, 2),
  price                 numeric(16, 2),
  plan_type             text,
  status                text,
  agreement_date        date,
  cancelled_on          date,
  refund_deduction_pct  numeric(5, 2),
  refund_amount         numeric(16, 2),
  refund_reason         text,
  extra                 jsonb
);

create table installments (
  id            text primary key,
  sale_id       text not null references sales (id) on delete cascade deferrable initially deferred,
  sort_order    integer not null,
  kind          text,
  label         text,
  amount        numeric(16, 2),
  due_date      date,
  milestone_id  text,
  extra         jsonb
);

create table receipts (
  id          text primary key,
  sort_order  integer not null,
  no          text,
  sale_id     text not null references sales (id) deferrable initially deferred,
  project_id  text not null references projects (id) deferrable initially deferred,
  date        date,
  amount      numeric(16, 2),
  method      text,
  ref         text,
  extra       jsonb
);

create table expenses (
  id           text primary key,
  sort_order   integer not null,
  project_id   text not null references projects (id) deferrable initially deferred,
  date         date,
  category     text,
  description  text,
  quantity     numeric(14, 2),
  rate         numeric(16, 2),
  order_id     text,
  voided_at    timestamptz,
  extra        jsonb
);

create table activity_log (
  id           text primary key,
  sort_order   integer not null,
  project_id   text,
  action       text,
  description  text,
  role         text,
  by_name      text,
  user_id      text,
  at           timestamptz,
  extra        jsonb
);

-- Dropdown choices the Administrator manages (expense categories, material units).
create table option_lists (
  kind        text not null,
  sort_order  integer not null,
  value       text not null,
  primary key (kind, sort_order)
);

-- Small values about the records themselves, such as the format version.
create table app_info (
  key    text primary key,
  value  jsonb
);

create index on landowners (project_id);
create index on permits (project_id);
create index on units (project_id);
create index on milestones (project_id);
create index on site_logs (project_id);
create index on sales (project_id);
create index on sales (customer_id);
create index on installments (sale_id);
create index on receipts (sale_id);
create index on expenses (project_id);

-- Same rule as 001: only the server (through pg) reads these, never Supabase's public Data API.
do $$
declare t text;
begin
  foreach t in array array['projects', 'landowners', 'building_types', 'permits', 'units', 'milestones', 'drawings', 'site_logs',
    'rfis', 'budget_changes', 'material_requests', 'purchase_orders', 'defects', 'customers', 'sales', 'installments',
    'receipts', 'expenses', 'activity_log', 'option_lists', 'app_info'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;
