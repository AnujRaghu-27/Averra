const { createApp } = require('./app');
const { env, validateEnvConfig } = require('./config/env');
const { ensureInitialAdmin } = require('./services/adminBootstrapService');
const { ensureDemoEnvironment } = require('./services/demoSeedService');
const { accountStore } = require('./storage/accountStore');
const { attendanceStore } = require('./storage/attendanceStore');

async function startServer() {
  validateEnvConfig();
  await accountStore.init();
  await attendanceStore.init();

  const bootstrapResult = await ensureInitialAdmin();
  if (bootstrapResult.created) {
    console.log(
      `[Bootstrap] Initial Admin created (${bootstrapResult.admin.adminId} / ${bootstrapResult.admin.email}).`
    );
  } else {
    console.log('[Bootstrap] Initial Admin already present; skipping creation.');
  }

  if (env.demo.enabled) {
    const demoResult = await ensureDemoEnvironment({ demoConfig: env.demo });
    for (const conflict of demoResult.conflicts) {
      console.warn(`[Demo Seed Warning] ${conflict.message}`);
    }
  }

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(
      `[Server] Averra backend listening on port ${env.port} (${env.nodeEnv})`
    );
  });

  function shutdown(signal) {
    console.log(`[Server] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

startServer().catch((error) => {
  console.error('[Startup Error]', error.message);
  process.exit(1);
});
