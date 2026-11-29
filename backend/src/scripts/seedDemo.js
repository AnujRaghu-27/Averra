const { env, validateEnvConfig } = require('../config/env');
const { ensureDemoEnvironment } = require('../services/demoSeedService');

async function main() {
  validateEnvConfig();
  const shouldReset = process.argv.includes('--reset');

  const result = await ensureDemoEnvironment({
    demoConfig: {
      ...env.demo,
      enabled: true,
    },
    reset: shouldReset,
  });

  console.log(
    shouldReset
      ? '[Demo Seed] Reset and re-seeded demo environment.'
      : '[Demo Seed] Verified demo environment.'
  );

  if (result.teacher?.account) {
    console.log(
      `[Demo Seed] Teacher: ${result.teacher.account.email} (${result.teacher.created ? 'created' : 'existing'})`
    );
  }
  if (result.student?.account) {
    console.log(
      `[Demo Seed] Student: ${result.student.account.studentId} / ${result.student.account.email} (${result.student.created ? 'created' : 'existing'})`
    );
  }
  if (result.fixtures?.createdClasses > 0) {
    console.log(
      `[Demo Seed] Sample fixtures: ${result.fixtures.createdClasses} classes, ${result.fixtures.createdSessions} sessions, ${result.fixtures.createdRecords} attendance records.`
    );
  }

  for (const conflict of result.conflicts) {
    console.warn(`[Demo Seed Warning] ${conflict.message}`);
  }
}

main().catch((error) => {
  console.error('[Demo Seed Error]', error.message);
  process.exit(1);
});
