/* Runs migrate or seed against the DEMO Supabase project, using .env.demo instead of .env:
     npm run demo -- migrate
     npm run demo -- seed
   Only .env.demo is read, so a missing setting stops the script instead of falling back to the dev database. */
const {spawnSync} = require('node:child_process');
const path = require('node:path');

const SCRIPTS = {migrate: 'migrate.js', seed: 'seed.js'};

// main(): runs the chosen script in a child process with ENV_FILE=.env.demo.
function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!SCRIPTS[command]) {
    console.error('Usage: npm run demo -- migrate   or   npm run demo -- seed');
    process.exit(1);
  }
  console.log(`Running ${command} against the demo project (.env.demo).`);
  const result = spawnSync(process.execPath, [path.join(__dirname, SCRIPTS[command]), ...rest], {
    stdio: 'inherit',
    env: {...process.env, ENV_FILE: '.env.demo'}
  });
  process.exit(result.status ?? 1);
}

main();
