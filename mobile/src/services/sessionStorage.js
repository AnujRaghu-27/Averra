import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'averra.session.token';
const STUDENT_TOKEN_STORAGE_KEY = 'averra.student.session.token';
const ADMIN_TOKEN_STORAGE_KEY = 'averra.admin.session.token';

async function saveByKey(key, token) {
  if (!token) {
    return;
  }
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, token);
    return;
  }
  await SecureStore.setItemAsync(key, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function getByKey(key) {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function clearByKey(key) {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const sessionStorage = {
  saveToken: (token) => saveByKey(TOKEN_STORAGE_KEY, token),
  getToken: () => getByKey(TOKEN_STORAGE_KEY),
  clearToken: () => clearByKey(TOKEN_STORAGE_KEY),
  saveStudentToken: (token) => saveByKey(STUDENT_TOKEN_STORAGE_KEY, token),
  getStudentToken: () => getByKey(STUDENT_TOKEN_STORAGE_KEY),
  clearStudentToken: () => clearByKey(STUDENT_TOKEN_STORAGE_KEY),
  saveAdminToken: (token) => saveByKey(ADMIN_TOKEN_STORAGE_KEY, token),
  getAdminToken: () => getByKey(ADMIN_TOKEN_STORAGE_KEY),
  clearAdminToken: () => clearByKey(ADMIN_TOKEN_STORAGE_KEY),
};
