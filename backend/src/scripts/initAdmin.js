const { validateEnvConfig } = require('../config/env');
const { ensureInitialAdmin } = require('../services/adminBootstrapService');

async function main() {
  validateEnvConfig();
  const result = await ensureInitialAdmin();

  if (result.created) {
    console.log(
      `Initial Admin created successfully: ${result.admin.adminId} (${result.admin.email})`
    );
  } else {
    console.log('Initial Admin already exists. No changes made.');
  }
}

main().catch((error) => {
  console.error('Admin initialization failed:', error.message);
  process.exit(1);
});
