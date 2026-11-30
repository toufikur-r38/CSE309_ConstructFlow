/* The table mapping loses nothing: records → rows → records gives back the same records.
   Runs without a database. Timestamps are compared as moments, because Postgres returns them in its own format. */
const assert = require('node:assert/strict');
const {sampleRecords} = require('../core/store.js');
const {toRows, fromRows, TABLE_NAMES} = require('../server/tables.js');

// normalise(): the records as plain JSON, with every timestamp written the same way.
function normalise(value) {
  return JSON.parse(JSON.stringify(value), (key, item) =>
    typeof item === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(item) ? new Date(item).toISOString() : item);
}

// asPostgres(): rows as Postgres would send them back: timestamps with +00:00, numbers as numbers.
function asPostgres(rows) {
  return JSON.parse(JSON.stringify(rows), (key, item) =>
    typeof item === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(item) ? new Date(item).toISOString().replace('Z', '+00:00') : item);
}

const records = normalise(sampleRecords());
const rows = toRows(records);
assert.deepEqual(Object.keys(rows).sort(), [...TABLE_NAMES].sort());
assert.deepEqual(normalise(fromRows(asPostgres(rows))), records);

// A second pass gives identical rows, so a save with no real change writes nothing.
assert.deepEqual(toRows(normalise(fromRows(asPostgres(rows)))), rows);

// Optional parts stay null, and empty dates stay '' in the app but NULL in the table.
const project = records.projects.find(item => !item.occupancy);
const back = normalise(fromRows(asPostgres(toRows(records)))).projects.find(item => item.id === project.id);
assert.equal(back.occupancy, null);
const pendingPermit = rows.permits.find(row => row.decided_on === null);
if (pendingPermit) assert.equal(back.permits.concat(...records.projects.map(item => item.permits)).find(item => item.id === pendingPermit.id).decidedOn, '');

// Unknown fields survive in the extra column.
const withExtra = normalise(sampleRecords());
withExtra.customers[0].referredBy = 'Website';
assert.equal(fromRows(asPostgres(toRows(withExtra))).customers[0].referredBy, 'Website');

console.log('PASS: every record survives the trip into the tables and back.');
