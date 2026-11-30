import {
  AVERRA_STORAGE_KEYS,
  createAsyncStorageManager,
} from './asyncStorageClient.js';
import { hashLocalPassword } from './localCrypto.js';
import {
  ACCOUNT_STATUS,
  ROLES,
  createAdminRecord,
  createStudentRecord,
  createTeacherRecord,
  normalizeEmail,
  sanitizeAccount,
} from './localModels.js';

const ADMIN_SEED_VERSION = 'anuj-initial-v2';

/**
 * Restored original Administrator identity and salted SHA-256 initial password hash.
 * Plain-text Admin passwords are never stored in source code or AsyncStorage.
 */
export const ORIGINAL_ADMIN_IDENTITY = Object.freeze({
  id: '658e0df2-96ec-48a3-964c-5c538b937727',
  name: 'Anuj Raghuwanshi',
  adminId: 'ADM-001',
  email: 'anuj@averra.edu',
  status: ACCOUNT_STATUS.ACTIVE,
});

const ORIGINAL_ADMIN_INITIAL_PASSWORD_HASH =
  'sha256i$1500$5e7d622f78974895368ce536fb0c58f0$bd543fd195164de631f402b483b9e81d325b4f8b2976bdf5626226ad84120c87';

export const DEFAULT_LOCAL_DEMO_TEACHER = Object.freeze({
  name: 'Demo Teacher',
  teacherId: 'DEMO-TCH-001',
  email: 'demo.teacher@averra.edu',
  password: 'Teacher@123',
});

export const DEFAULT_LOCAL_DEMO_STUDENT = Object.freeze({
  name: 'Demo Student',
  studentId: 'stu26a0001',
  email: 'stu26a0001@averra.edu',
  password: 'Student@123',
});

function createDefaultSettingsPayload() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    institutionDomain: 'averra.edu',
    passwordMinLength: 8,
    bootstrapInitialized: false,
    demoInitialized: false,
    adminPasswordSeedVersion: null,
  };
}

async function resolveOrCreateDemoTeacher({ store, teacherConfig, conflicts }) {
  const email = normalizeEmail(teacherConfig?.email);
  const teacherId = String(teacherConfig?.teacherId || '').trim();
  const name = String(teacherConfig?.name || 'Demo Teacher').trim();
  const password = teacherConfig?.password || '';

  if (!email || !teacherId || typeof password !== 'string' || password.length < 8) {
    return null;
  }

  const byEmail = await store.findByEmail(email);
  const byId = await store.findByIdentifier(teacherId, ROLES.TEACHER);

  if (byEmail?.isDemo) {
    return { account: sanitizeAccount(byEmail), created: false };
  }
  if (byId?.isDemo) {
    return { account: sanitizeAccount(byId), created: false };
  }
  if (byEmail || byId) {
    conflicts.push({
      role: ROLES.TEACHER,
      identifier: email,
      reason: 'INSTITUTIONAL_ACCOUNT_CONFLICT',
    });
    return null;
  }

  const passwordHash = await hashLocalPassword(password);
  const saved = await store.createAccount(
    ROLES.TEACHER,
    createTeacherRecord({
      name,
      teacherId,
      email,
      passwordHash,
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: false,
      isDemo: true,
    })
  );
  return { account: sanitizeAccount(saved), created: true };
}

async function resolveOrCreateDemoStudent({ store, studentConfig, conflicts }) {
  const email = normalizeEmail(studentConfig?.email);
  const studentId = String(studentConfig?.studentId || '').trim();
  const name = String(studentConfig?.name || 'Demo Student').trim();
  const password = studentConfig?.password || '';

  if (!email || !studentId || typeof password !== 'string' || password.length < 8) {
    return null;
  }

  const byEmail = await store.findByEmail(email);
  const byId = await store.findByIdentifier(studentId, ROLES.STUDENT);

  if (byEmail?.isDemo) {
    return { account: sanitizeAccount(byEmail), created: false };
  }
  if (byId?.isDemo) {
    return { account: sanitizeAccount(byId), created: false };
  }
  if (byEmail || byId) {
    conflicts.push({
      role: ROLES.STUDENT,
      identifier: studentId,
      reason: 'INSTITUTIONAL_ACCOUNT_CONFLICT',
    });
    return null;
  }

  const passwordHash = await hashLocalPassword(password);
  const saved = await store.createAccount(
    ROLES.STUDENT,
    createStudentRecord({
      name,
      studentId,
      email,
      passwordHash,
      status: ACCOUNT_STATUS.ACTIVE,
      mustChangePassword: false,
      isDemo: true,
    })
  );
  return { account: sanitizeAccount(saved), created: true };
}

export function createLocalBootstrap({
  storage,
  accountStore,
  attendanceStore,
  revocationStore,
  adminIdentity = ORIGINAL_ADMIN_IDENTITY,
  adminConfig = null,
  demoConfig = {
    enabled: true,
    teacher: DEFAULT_LOCAL_DEMO_TEACHER,
    student: DEFAULT_LOCAL_DEMO_STUDENT,
  },
}) {
  const settingsManager = createAsyncStorageManager(
    storage,
    AVERRA_STORAGE_KEYS.SETTINGS,
    createDefaultSettingsPayload
  );

  let initPromise = null;

  async function runBootstrap({ resetDemo = false } = {}) {
    await accountStore.init();
    await attendanceStore.init();
    await revocationStore.init();

    const currentSettings = await settingsManager.readRaw();
    const admins = await accountStore.getAccountsByRole(ROLES.ADMIN);

    if (adminConfig?.email && adminConfig?.password) {
      if (admins.length === 0) {
        const passwordHash = await hashLocalPassword(adminConfig.password);
        await accountStore.createAccount(
          ROLES.ADMIN,
          createAdminRecord({
            id: adminConfig.id || adminIdentity.id,
            name: adminConfig.name || adminIdentity.name,
            adminId: adminConfig.adminId || adminIdentity.adminId,
            email: adminConfig.email,
            passwordHash,
            status: ACCOUNT_STATUS.ACTIVE,
          })
        );
      }
    } else if (admins.length === 0) {
      await accountStore.createAccount(
        ROLES.ADMIN,
        createAdminRecord({
          id: adminIdentity.id,
          name: adminIdentity.name,
          adminId: adminIdentity.adminId,
          email: adminIdentity.email,
          passwordHash: ORIGINAL_ADMIN_INITIAL_PASSWORD_HASH,
          status: ACCOUNT_STATUS.ACTIVE,
        })
      );
    } else if (currentSettings.adminPasswordSeedVersion !== ADMIN_SEED_VERSION) {
      // Restore Anuj Raghuwanshi's identity and initial passwordHash once on existing local Admin
      // (including legacy generic Admin records) without duplicating accounts or touching other roles.
      const primaryAdmin = admins[0];
      await accountStore.updateAccount(primaryAdmin.id, (existing) => ({
        ...existing,
        name: adminIdentity.name,
        adminId: adminIdentity.adminId,
        email: normalizeEmail(adminIdentity.email),
        status: ACCOUNT_STATUS.ACTIVE,
        passwordHash: ORIGINAL_ADMIN_INITIAL_PASSWORD_HASH,
      }));
    }

    const conflicts = [];
    let demoResult = { teacher: null, student: null, fixtures: null, conflicts };

    if (demoConfig?.enabled || resetDemo) {
      if (resetDemo) {
        await attendanceStore.clearDemoData();
        await accountStore.removeDemoAccounts();
      }

      const teacherRes = await resolveOrCreateDemoTeacher({
        store: accountStore,
        teacherConfig: demoConfig?.teacher || DEFAULT_LOCAL_DEMO_TEACHER,
        conflicts,
      });
      const studentRes = await resolveOrCreateDemoStudent({
        store: accountStore,
        studentConfig: demoConfig?.student || DEFAULT_LOCAL_DEMO_STUDENT,
        conflicts,
      });
      const fixtures = teacherRes?.account
        ? await attendanceStore.seedDemoFixtures({
            demoTeacherAccountId: teacherRes.account.id,
            demoStudentAccountId: studentRes?.account?.id || null,
            reset: resetDemo,
          })
        : { createdClasses: 0, createdSessions: 0, createdRecords: 0, skipped: true };

      demoResult = {
        teacher: teacherRes,
        student: studentRes,
        fixtures,
        conflicts,
      };
    }

    await settingsManager.withWriteLock(async () => {
      const settings = await settingsManager.readRaw();
      settings.bootstrapInitialized = true;
      settings.demoInitialized = Boolean(demoConfig?.enabled || resetDemo);
      settings.adminPasswordSeedVersion = ADMIN_SEED_VERSION;
      await settingsManager.writeAtomically(settings);
    });

    return demoResult;
  }

  function ensureInitialized() {
    if (!initPromise) {
      initPromise = runBootstrap({ resetDemo: false }).catch((error) => {
        initPromise = null;
        throw error;
      });
    }
    return initPromise;
  }

  async function resetDemoEnvironment() {
    initPromise = runBootstrap({ resetDemo: true });
    return initPromise;
  }

  return {
    adminIdentity,
    ensureInitialized,
    resetDemoEnvironment,
  };
}
