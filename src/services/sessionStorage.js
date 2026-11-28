import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const TOKEN_STORAGE_KEY = 'averra.session.token';

let webFallbackToken = null;

async function saveToken(token) {
  if (!token) {
    return;
  }
  if (Platform.OS === 'web') {
    webFallbackToken = token;
    return;
  }
  await SecureStore.setItemAsync(TOKEN_STORAGE_KEY, token, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}

async function getToken() {
  if (Platform.OS === 'web') {
    return webFallbackToken;
  }
  return SecureStore.getItemAsync(TOKEN_STORAGE_KEY);
}

async function clearToken() {
  if (Platform.OS === 'web') {
    webFallbackToken = null;
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_STORAGE_KEY);
}

export const sessionStorage = {
  saveToken,
  getToken,
  clearToken,
};
