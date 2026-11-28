import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'averra.session.token';
const ADMIN_TOKEN_STORAGE_KEY = 'averra.admin.session.token';

let webFallbackToken = null;
let webFallbackAdminToken = null;

async function saveByKey(key, token, isAdmin = false) {
  if (!token) {
    return;
  }
  if (Platform.OS === 'web') {
    if (isAdmin) {
      webFallbackAdminToken = token;
    } else {
      webFallbackToken = token;
    }
    return;
  }
  await SecureStore.setItemAsync(key, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function getByKey(key, isAdmin = false) {
  if (Platform.OS === 'web') {
    return isAdmin ? webFallbackAdminToken : webFallbackToken;
  }
  return SecureStore.getItemAsync(key);
}

async function clearByKey(key, isAdmin = false) {
  if (Platform.OS === 'web') {
    if (isAdmin) {
      webFallbackAdminToken = null;
    } else {
      webFallbackToken = null;
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export const sessionStorage = {
  saveToken: (token) => saveByKey(TOKEN_STORAGE_KEY, token, false),
  getToken: () => getByKey(TOKEN_STORAGE_KEY, false),
  clearToken: () => clearByKey(TOKEN_STORAGE_KEY, false),
  saveAdminToken: (token) => saveByKey(ADMIN_TOKEN_STORAGE_KEY, token, true),
  getAdminToken: () => getByKey(ADMIN_TOKEN_STORAGE_KEY, true),
  clearAdminToken: () => clearByKey(ADMIN_TOKEN_STORAGE_KEY, true),
};
