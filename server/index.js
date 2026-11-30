/* Starts the server: npm start (or npm run dev to restart on every file change). */
let config;
try {
  config = require('./config');
} catch (error) {
  console.error('ConstructFlow cannot start: ' + error.message);
  process.exit(1);
}

const {createApp} = require('./app');
const db = require('./db');

// Express 5 passes a start-up error (such as the port being in use) to this callback.
const server = createApp().listen(config.port, error => {
  if (error) {
    console.error(error.code === 'EADDRINUSE'
      ? `Port ${config.port} is already in use. Another ConstructFlow server is probably running: stop it, or set PORT in .env.`
      : 'The server could not start: ' + error.message);
    process.exit(1);
  }
  console.log(`ConstructFlow is running at http://localhost:${server.address().port}`);
  console.log(`Database check: http://localhost:${server.address().port}/api/health`);
});

// Hosts such as Render stop the app with SIGTERM: finish open requests, then close the database pool.
function shutdown(signal) {
  console.log(`${signal} received, shutting down.`);
  server.close(() => db.pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
