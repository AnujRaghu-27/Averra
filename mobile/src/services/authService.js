import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, createAuthService } from './createAuthService';

export { ApiError };
export const authService = createAuthService({ storage: AsyncStorage });
