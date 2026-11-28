// Startup file for Plesk / cPanel (Phusion Passenger).
// Passenger loads the startup file with require(); the server is an ES module that uses
// top-level await, which require() cannot load, so this CommonJS shim imports it instead.
// In Plesk set "Application Startup File" to: app.cjs
import('./server/index.js').catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
