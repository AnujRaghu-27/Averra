import Constants from 'expo-constants';
import { ApiError, createAuthService } from './createAuthService';

function resolveBackendBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL;
  if (configuredUrl && configuredUrl.trim()) {
    return configuredUrl.trim();
  }

  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    '';
  const host = hostUri.split(':')[0];

  if (host) {
    return `http://${host}:4000`;
  }

  return 'http://127.0.0.1:4000';
}

export const API_BASE_URL = resolveBackendBaseUrl();
export { ApiError };
export const authService = createAuthService({ baseUrl: API_BASE_URL });
