/* One-time move: copies the records from the old app_state JSON row into the new tables.
   Run after npm run migrate: npm run move-data. The app_state row is left as it is, as a backup.
   It refuses to run when the tables already hold records, so it can never overwrite newer data. */
async function main() {
  const db = require('../server/db');
  const {saveState} = require('../server/state');
  try {
    const old = await db.query('select data from app_state where id = 1');
    if (!old.rows[0]) throw new Error('There is no app_state row to move. Run npm run seed instead.');
    const filled = await db.query('select count(*)::int as count from projects');
    if (filled.rows[0].count > 0 && !process.argv.includes('--force')) {
      throw new Error('The tables already hold records. Moving again would replace them; add --force only if you are sure.');
    }
    await db.tx(client => saveState(client, old.rows[0].data));
    const counts = await db.query('select (select count(*) from projects) as projects, (select count(*) from sales) as sales, (select count(*) from receipts) as receipts');
    console.log('Moved into the tables:', counts.rows[0]);
  } finally {
    await db.pool.end();
  }
}

main().catch(error => {
  console.error('Move failed, nothing was changed: ' + error.message);
  process.exit(1);
});
