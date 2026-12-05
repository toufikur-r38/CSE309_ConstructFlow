/* How the records object maps to the database tables (Track B, simple version).
   The business rules in core/store.js still work on one records object. This file only turns that
   object into table rows (toRows) and rows back into the object (fromRows). It has no database code,
   so the round-trip test can check it without Supabase.

   Column kinds:
     text  a string, stored as is
     day   a calendar day (date column); '' in the app is NULL in the table
     time  a moment (timestamptz); '' in the app is NULL in the table
     time? a moment that is null in the app when not set
     num   a number (numeric column)          int   a whole number
     bool  true / false
     opt   text that the app leaves out entirely when it is not set
     ref   the id of a linked record; '' (no link) in the app is NULL in the table
     optday / opttime   a day or moment that the app leaves out when it is not set */

// Each table: name, where its rows live, and [column, path in the record, kind] for every field.
// parent: the table whose records hold this list ('projects' or 'sales'); list: the path inside that record.
const TABLES = [
  {name: 'projects', list: 'projects', cols: [
    ['name', 'name', 'text'], ['location', 'location', 'text'], ['authority', 'authority', 'text'],
    ['start_date', 'start', 'day'], ['end_date', 'end', 'day'], ['cost_budget', 'costBudget', 'num'],
    ['status', 'status', 'text'], ['created_at', 'createdAt', 'time'], ['closed_at', 'closedAt', 'time?'],
    ['land_mouza', 'land.mouza', 'text'], ['land_dag_no', 'land.dagNo', 'text'], ['land_khatian_no', 'land.khatianNo', 'text'],
    ['land_area_katha', 'land.areaKatha', 'num'], ['land_developer_share', 'land.developerShare', 'num'],
    ['land_signing_money', 'land.signingMoney', 'num'], ['land_monthly_rent', 'land.monthlyRent', 'num'],
    ['land_agreement_date', 'land.agreementDate', 'day'], ['land_deed_no', 'land.deedNo', 'text'],
    ['building_storeys', 'building.storeys', 'int'], ['building_basements', 'building.basements', 'int'],
    ['building_parking_slots', 'building.parkingSlots', 'int'],
    ['rate_per_sft', 'pricing.ratePerSft', 'num'], ['parking_price', 'pricing.parkingPrice', 'num'], ['utility_charge', 'pricing.utilityCharge', 'num'],
    ['occupancy_certificate_no', 'occupancy.certificateNo', 'text'], ['occupancy_date', 'occupancy.date', 'day'],
    ['association_name', 'association.name', 'text'], ['association_president', 'association.president', 'text'], ['association_date', 'association.date', 'day']
  ],
  // Optional parts of a project: null in the app when their first column is NULL.
  groups: {building: 'building_storeys', occupancy: 'occupancy_certificate_no', association: 'association_name'},
  // Lists inside a project that have their own tables, so they are not copied into "extra".
  children: ['land', 'permits', 'building', 'units', 'packages', 'drawings', 'logs', 'rfis', 'changes', 'requests', 'orders', 'punch']},

  {name: 'landowners', parent: 'projects', list: 'land.owners', cols: [['name', 'name', 'text'], ['nid', 'nid', 'text'], ['phone', 'phone', 'text']]},
  {name: 'building_types', parent: 'projects', list: 'building.types', noId: true, cols: [['code', 'code', 'text'], ['size_sft', 'sizeSft', 'num'], ['beds', 'beds', 'int']]},
  {name: 'permits', parent: 'projects', list: 'permits', cols: [
    ['type', 'type', 'text'], ['ref_no', 'refNo', 'text'], ['submitted_at', 'submittedAt', 'day'], ['fee', 'fee', 'num'],
    ['status', 'status', 'text'], ['decided_on', 'decidedOn', 'day']]},
  {name: 'units', parent: 'projects', list: 'units', cols: [
    ['label', 'label', 'text'], ['floor', 'floor', 'int'], ['type', 'type', 'text'], ['size_sft', 'sizeSft', 'num'], ['beds', 'beds', 'int'],
    ['owner', 'owner', 'text'], ['status', 'status', 'text'],
    ['handover_date', 'handover.date', 'day'], ['handover_received_by', 'handover.receivedBy', 'text'], ['handover_letter_no', 'handover.letterNo', 'text']],
  groups: {handover: 'handover_date'}},
  {name: 'milestones', parent: 'projects', list: 'packages', cols: [
    ['name', 'name', 'text'], ['quantity', 'quantity', 'num'], ['unit', 'unit', 'text'], ['weight', 'weight', 'num'], ['start_date', 'start', 'day'], ['end_date', 'end', 'day']]},
  {name: 'drawings', parent: 'projects', list: 'drawings', cols: [
    ['milestone_id', 'packageId', 'ref'], ['reference', 'reference', 'text'], ['revision', 'revision', 'text'], ['title', 'title', 'text'],
    ['url', 'url', 'text'], ['approved', 'approved', 'bool'], ['superseded', 'superseded', 'bool']]},
  {name: 'site_logs', parent: 'projects', list: 'logs', cols: [
    ['milestone_id', 'packageId', 'ref'], ['quantity', 'quantity', 'num'], ['progress', 'progress', 'int'], ['date', 'date', 'day'], ['notes', 'notes', 'text'],
    ['labour', 'labour', 'int'], ['weather', 'weather', 'text'], ['blocker', 'blocker', 'text'], ['drawing_id', 'drawingId', 'text'],
    ['drawing_reference', 'drawingReference', 'text'], ['at', 'at', 'time']]},
  {name: 'rfis', parent: 'projects', list: 'rfis', cols: [
    ['site_log_id', 'logId', 'ref'], ['milestone_id', 'packageId', 'ref'], ['question', 'question', 'text'],
    ['drawing_reference', 'drawingReference', 'text'], ['response', 'response', 'text'], ['at', 'at', 'time']]},
  {name: 'budget_changes', parent: 'projects', list: 'changes', cols: [
    ['title', 'title', 'text'], ['reason', 'reason', 'text'], ['amount', 'amount', 'num'], ['rfi_id', 'rfiId', 'text'],
    ['status', 'status', 'text'], ['at', 'at', 'time'], ['decided_at', 'decidedAt', 'opttime']]},
  {name: 'material_requests', parent: 'projects', list: 'requests', cols: [
    ['milestone_id', 'packageId', 'ref'], ['item', 'item', 'text'], ['quantity', 'quantity', 'num'], ['unit', 'unit', 'text'],
    ['status', 'status', 'text'], ['at', 'at', 'time']]},
  {name: 'purchase_orders', parent: 'projects', list: 'orders', cols: [
    ['request_id', 'requestId', 'ref'], ['item', 'item', 'text'], ['quantity', 'quantity', 'num'], ['unit', 'unit', 'text'],
    ['supplier', 'supplier', 'text'], ['rate', 'rate', 'num'], ['expected', 'expected', 'day'], ['status', 'status', 'text'],
    ['received_at', 'receivedAt', 'time?']]},
  {name: 'defects', parent: 'projects', list: 'punch', cols: [
    ['description', 'description', 'text'], ['unit_id', 'unitId', 'text'], ['resolved_at', 'resolvedAt', 'time?']]},

  {name: 'customers', list: 'customers', cols: [
    ['name', 'name', 'text'], ['phone', 'phone', 'text'], ['nid', 'nid', 'text'], ['email', 'email', 'text'],
    ['address', 'address', 'text'], ['created_at', 'createdAt', 'time']]},
  {name: 'sales', list: 'sales', cols: [
    ['no', 'no', 'text'], ['project_id', 'projectId', 'text'], ['unit_id', 'unitId', 'text'], ['customer_id', 'customerId', 'text'],
    ['date', 'date', 'day'], ['rate', 'rate', 'num'], ['parking', 'parking', 'int'], ['utility', 'utility', 'num'],
    ['discount', 'discount', 'num'], ['price', 'price', 'num'], ['plan_type', 'planType', 'text'], ['status', 'status', 'text'],
    ['agreement_date', 'agreementDate', 'day'], ['cancelled_on', 'cancelledOn', 'day'],
    ['refund_deduction_pct', 'refund.deductionPct', 'num'], ['refund_amount', 'refund.amount', 'num'], ['refund_reason', 'refund.reason', 'text']],
  groups: {refund: 'refund_amount'}, children: ['plan']},
  {name: 'installments', parent: 'sales', list: 'plan', cols: [
    ['kind', 'kind', 'text'], ['label', 'label', 'text'], ['amount', 'amount', 'num'], ['due_date', 'dueDate', 'optday'], ['milestone_id', 'milestoneId', 'opt']]},
  {name: 'receipts', list: 'receipts', cols: [
    ['no', 'no', 'text'], ['sale_id', 'saleId', 'text'], ['project_id', 'projectId', 'text'], ['date', 'date', 'day'],
    ['amount', 'amount', 'num'], ['method', 'method', 'text'], ['ref', 'ref', 'text']]},
  {name: 'expenses', list: 'costs', cols: [
    ['project_id', 'projectId', 'text'], ['date', 'date', 'day'], ['category', 'category', 'text'], ['description', 'description', 'text'],
    ['quantity', 'quantity', 'num'], ['rate', 'rate', 'num'], ['order_id', 'orderId', 'text'], ['voided_at', 'voidedAt', 'time?']]},
  // The newest event is first in the app, so sort_order counts from the oldest; old rows never renumber.
  {name: 'activity_log', list: 'audit', reverse: true, cols: [
    ['project_id', 'projectId', 'text'], ['action', 'action', 'text'], ['description', 'description', 'text'], ['role', 'role', 'text'],
    ['by_name', 'by', 'opt'], ['user_id', 'userId', 'opt'], ['at', 'at', 'time']]}
];

// Top-level keys stored in their own tables; anything else at the top goes to app_info.
const LISTS = new Set(['projects', 'customers', 'sales', 'receipts', 'costs', 'audit', 'settings']);
const PARENT_COLUMN = {projects: 'project_id', sales: 'sale_id'};

// get() / put(): read or write a value at a dotted path such as "land.dagNo".
const get = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
function put(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let target = object;
  for (const key of keys) target = target[key] ??= {};
  target[last] = value;
}

const iso = value => new Date(value).toISOString();

// toDb(): one app value as a table value.
function toDb(kind, value) {
  if (value === undefined || value === null) return null;
  if (['day', 'time', 'optday', 'opttime', 'ref'].includes(kind) && value === '') return null;
  return value;
}

// fromDb(): one table value as the app expects it. undefined means "leave the key out".
function fromDb(kind, value) {
  if (kind === 'day' || kind === 'ref') return value ?? '';
  if (kind === 'time') return value == null ? '' : iso(value);
  if (kind === 'time?') return value == null ? null : iso(value);
  if (kind === 'opt' || kind === 'optday') return value ?? undefined;
  if (kind === 'opttime') return value == null ? undefined : iso(value);
  if ((kind === 'num' || kind === 'int') && value != null) return Number(value);
  return value;
}

// handledKeys(): the record keys that have a column or a table, so "extra" keeps only the rest.
function handledKeys(table) {
  return new Set(['id', ...table.cols.map(([, path]) => path.split('.')[0]), ...(table.children || []), ...Object.keys(table.groups || {})]);
}

// rowOf(): one record as one table row.
function rowOf(table, record, order, parentId) {
  const row = {};
  if (!table.noId) row.id = record.id;
  if (table.parent) row[PARENT_COLUMN[table.parent]] = parentId;
  row.sort_order = order;
  for (const [column, path, kind] of table.cols) row[column] = toDb(kind, get(record, path));
  const handled = handledKeys(table);
  const extra = Object.fromEntries(Object.entries(record).filter(([key]) => !handled.has(key)));
  row.extra = Object.keys(extra).length ? extra : null;
  return row;
}

// toRows(): the whole records object as {tableName: rows}.
function toRows(records) {
  const rows = {};
  for (const table of TABLES) {
    const owners = table.parent ? records[table.parent] : [null];
    rows[table.name] = owners.flatMap(owner => {
      const items = (owner ? get(owner, table.list) : records[table.list]) || [];
      return items.map((item, index) => rowOf(table, item, table.reverse ? items.length - 1 - index : index, owner?.id));
    });
  }
  rows.option_lists = Object.entries(records.settings || {}).flatMap(([kind, values]) =>
    values.map((value, index) => ({kind, sort_order: index, value: String(value)})));
  rows.app_info = Object.entries(records).filter(([key]) => !LISTS.has(key)).map(([key, value]) => ({key, value}));
  return rows;
}

// recordOf(): one table row back as the record the app uses.
function recordOf(table, row) {
  const record = table.noId ? {} : {id: row.id};
  for (const [column, path, kind] of table.cols) {
    const group = path.includes('.') && table.groups?.[path.split('.')[0]];
    if (group && row[group] == null) continue;
    const value = fromDb(kind, row[column]);
    if (value !== undefined) put(record, path, value);
  }
  for (const group of Object.keys(table.groups || {})) if (row[table.groups[group]] == null) record[group] = null;
  return Object.assign(record, row.extra || {});
}

// fromRows(): {tableName: rows} (each sorted by sort_order) back into the records object.
function fromRows(data) {
  const records = Object.fromEntries((data.app_info || []).map(row => [row.key, row.value]));
  const byId = {};
  for (const table of TABLES) {
    const rows = (data[table.name] || []).slice().sort((a, b) => a.sort_order - b.sort_order);
    if (table.reverse) rows.reverse();
    if (!table.parent) {
      records[table.list] = rows.map(row => recordOf(table, row));
      // Every project starts with empty child lists, so a project without permits still has permits: [].
      if (table.name === 'projects') records.projects.forEach(project => {
        project.land.owners = [];
        if (project.building) project.building.types = [];
        for (const key of ['permits', 'units', 'packages', 'drawings', 'logs', 'rfis', 'changes', 'requests', 'orders', 'punch']) project[key] = [];
      });
      if (table.name === 'sales') records.sales.forEach(sale => {sale.plan = [];});
      byId[table.list] = new Map(records[table.list].map(record => [record.id, record]));
      continue;
    }
    for (const row of rows) {
      const owner = byId[table.parent].get(row[PARENT_COLUMN[table.parent]]);
      if (!owner) continue;
      let list = get(owner, table.list);
      if (!list) {
        if (table.name === 'building_types' && !owner.building) continue;
        list = [];
        put(owner, table.list, list);
      }
      list.push(recordOf(table, row));
    }
  }
  records.settings = {};
  for (const row of (data.option_lists || []).slice().sort((a, b) => a.sort_order - b.sort_order)) (records.settings[row.kind] ??= []).push(row.value);
  return records;
}

// Primary key of each table, for upserts and deletes.
const keyOf = name => name === 'building_types' ? ['project_id', 'sort_order'] : name === 'option_lists' ? ['kind', 'sort_order'] : name === 'app_info' ? ['key'] : ['id'];
// Every table, in the order the load query reads them.
const TABLE_NAMES = [...TABLES.map(table => table.name), 'option_lists', 'app_info'];

module.exports = {TABLES, TABLE_NAMES, toRows, fromRows, keyOf};
