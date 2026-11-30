/* Storage: every business record lives in its own table (projects, units, sales, receipts …).
   server/tables.js maps the tables to the records object the business rules in core/store.js use.
   A write takes a lock, loads the tables, runs the SAME store rules, and writes back only the rows
   that changed, all in one transaction. Two writes can never overwrite each other, and a failed rule saves nothing. */
const {createStore, STORAGE_KEY} = require('../core/store.js');
const db = require('./db');
const {httpError} = require('./middleware/errors');
const {TABLE_NAMES, toRows, fromRows, keyOf} = require('./tables');

const NOT_SEEDED = 'There are no records yet. Run npm run seed to load the sample projects.';
// Any fixed number works; every write waits for this one lock, so saves run one at a time.
const WRITE_LOCK = 309001;

// One query reads every table as JSON, so a page load is a single round trip to Supabase.
const LOAD_SQL = 'select json_build_object(' +
  TABLE_NAMES.map(name => `'${name}', (select coalesce(json_agg(t), '[]'::json) from ${name} t)`).join(', ') + ') as data';

// memoryStorage(): the localStorage-like object createStore expects, holding one records object.
function memoryStorage(data) {
  let saved = JSON.stringify(data);
  let changed = false;
  return {
    getItem: key => key === STORAGE_KEY ? saved : null,
    setItem: (key, value) => {
      if (key !== STORAGE_KEY) return;
      saved = value;
      changed = true;
    },
    get changed() { return changed; },
    get saved() { return saved; }
  };
}

/* runOn(): runs fn(store, data) against a copy of the records, acting as actor (the signed-in user).
   Returns the result and, when the store saved something, the new records as JSON text.
   No database here, so the access tests can use it directly. */
function runOn(data, actor, fn) {
  const storage = memoryStorage(data);
  const store = createStore(storage, actor);
  const result = fn(store, JSON.parse(storage.saved));
  return {result, saved: storage.changed ? storage.saved : null};
}

// load(): every table, turned back into the records object.
async function load(client) {
  const {rows} = await client.query(LOAD_SQL);
  const data = rows[0].data;
  if (!data.app_info.some(row => row.key === 'version')) throw httpError(503, NOT_SEEDED);
  return fromRows(data);
}

// readState(): the current records, unfiltered. The caller filters them per user (scope.js).
const readState = () => load(db);

// insertSql(): adds rows given as a JSON array; with columns, an existing row with the same key is replaced.
function insertSql(name, columns = null) {
  const sql = `insert into ${name} select * from json_populate_recordset(null::${name}, $1::json)`;
  if (!columns) return sql;
  const keys = keyOf(name);
  const set = columns.filter(column => !keys.includes(column)).map(column => `${column} = excluded.${column}`).join(', ');
  return sql + ` on conflict (${keys.join(', ')}) do update set ${set}`;
}

// writeChanges(): saves only what differs between the old and new rows of each table.
async function writeChanges(client, before, after) {
  for (const name of TABLE_NAMES) {
    const keys = keyOf(name);
    const keyText = row => keys.map(key => row[key]).join('\u0000');
    const old = new Map(before[name].map(row => [keyText(row), JSON.stringify(row)]));
    const changed = after[name].filter(row => old.get(keyText(row)) !== JSON.stringify(row));
    const kept = new Set(after[name].map(keyText));
    const removed = before[name].filter(row => !kept.has(keyText(row)));
    if (!changed.length && !removed.length) continue;
    if (keys.length > 1 || keys[0] !== 'id') {
      // Small tables without their own id (building types, option lists, app info): replace them whole.
      await client.query(`delete from ${name}`);
      if (after[name].length) await client.query(insertSql(name), [JSON.stringify(after[name])]);
      continue;
    }
    if (removed.length) await client.query(`delete from ${name} where id = any($1::text[])`, [removed.map(row => row.id)]);
    if (changed.length) await client.query(insertSql(name, Object.keys(changed[0])), [JSON.stringify(changed)]);
  }
}

// withState(): lock, load, run fn through runOn, save the changed rows, commit.
async function withState(actor, fn) {
  return db.tx(async client => {
    await client.query('select pg_advisory_xact_lock($1)', [WRITE_LOCK]);
    const records = await load(client);
    const {result, saved} = runOn(records, actor, fn);
    if (saved) await writeChanges(client, toRows(records), toRows(JSON.parse(saved)));
    return result;
  });
}

// saveState(): replaces every record in every table (used by the seed and move scripts only).
async function saveState(client, data) {
  await client.query('select pg_advisory_xact_lock($1)', [WRITE_LOCK]);
  await client.query(`truncate ${TABLE_NAMES.join(', ')}`);
  const rows = toRows(data);
  for (const name of TABLE_NAMES) {
    if (rows[name].length) await client.query(insertSql(name), [JSON.stringify(rows[name])]);
  }
}

module.exports = {readState, withState, saveState, runOn, memoryStorage, NOT_SEEDED};
