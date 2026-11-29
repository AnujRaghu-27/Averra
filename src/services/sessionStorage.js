import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'averra.session.token';
const STUDENT_TOKEN_STORAGE_KEY = 'averra.student.session.token';
const ADMIN_TOKEN_STORAGE_KEY = 'averra.admin.session.token';

const webFallbackTokens = {
  teacher: null,
  student: null,
  admin: null,
};

async function saveByKey(key, slot, token) {
  if (!token) {
    return;
  }
  if (Platform.OS === 'web') {
    webFallbackTokens[slot] = token;
    return;
  }
  await SecureStore.setItemAsync(key, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function getByKey(key, slot) {
  if (Platform.OS === 'web') {
    return webFallbackTokens[slot];
  }
  return SecureStore.getItemAsync(key);
}

async function clearByKey(key, slot) {
  if (Platform.OS === 'web') {
    webFallbackTokens[slot] = null;
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const sessionStorage = {
  saveToken: (token) => saveByKey(TOKEN_STORAGE_KEY, 'teacher', token),
  getToken: () => getByKey(TOKEN_STORAGE_KEY, 'teacher'),
  clearToken: () => clearByKey(TOKEN_STORAGE_KEY, 'teacher'),
  saveStudentToken: (token) => saveByKey(STUDENT_TOKEN_STORAGE_KEY, 'student', token),
  getStudentToken: () => getByKey(STUDENT_TOKEN_STORAGE_KEY, 'student'),
  clearStudentToken: () => clearByKey(STUDENT_TOKEN_STORAGE_KEY, 'student'),
  saveAdminToken: (token) => saveByKey(ADMIN_TOKEN_STORAGE_KEY, 'admin', token),
  getAdminToken: () => getByKey(ADMIN_TOKEN_STORAGE_KEY, 'admin'),
  clearAdminToken: () => clearByKey(ADMIN_TOKEN_STORAGE_KEY, 'admin'),
};
