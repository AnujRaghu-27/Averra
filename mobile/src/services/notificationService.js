import { Linking, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

let isHandlerConfigured = false;
const scheduledNotificationIds = new Set();

function ensureNotificationHandler() {
  if (isHandlerConfigured || Platform.OS === 'web') {
    return;
  }
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    isHandlerConfigured = true;
  } catch {
    // Web / unsupported runtime fallback
  }
}

export async function getNotificationPermissionState() {
  if (Platform.OS === 'web') {
    return { status: 'denied', granted: false, canAskAgain: false };
  }

  try {
    ensureNotificationHandler();
    const result = await Notifications.getPermissionsAsync();
    const granted = Boolean(result?.granted || result?.status === 'granted');
    return {
      status: granted ? 'granted' : result?.status || 'undetermined',
      granted,
      canAskAgain: result?.canAskAgain !== false,
    };
  } catch {
    return { status: 'denied', granted: false, canAskAgain: false };
  }
}

export async function requestNotificationPermission() {
  if (Platform.OS === 'web') {
    return { status: 'denied', granted: false, canAskAgain: false };
  }

  try {
    ensureNotificationHandler();
    const current = await getNotificationPermissionState();
    if (current.granted) {
      return current;
    }

    const requested = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowBadge: true,
        allowSound: true,
      },
    });

    const granted = Boolean(requested?.granted || requested?.status === 'granted');
    return {
      status: granted ? 'granted' : requested?.status || 'denied',
      granted,
      canAskAgain: requested?.canAskAgain !== false,
    };
  } catch {
    return { status: 'denied', granted: false, canAskAgain: false };
  }
}

export async function openSystemNotificationSettings() {
  try {
    await Linking.openSettings();
  } catch {
    // Ignore unsupported platform settings calls
  }
}

export async function sendLocalNotification({ id, title, body, data = {} }) {
  if (Platform.OS === 'web') {
    return false;
  }

  const dedupeKey = id ? String(id) : null;
  if (dedupeKey && scheduledNotificationIds.has(dedupeKey)) {
    return false;
  }

  try {
    const permission = await getNotificationPermissionState();
    if (!permission.granted) {
      return false;
    }

    ensureNotificationHandler();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: String(title || 'Averra Update'),
        body: String(body || ''),
        data,
      },
      trigger: null,
    });

    if (dedupeKey) {
      scheduledNotificationIds.add(dedupeKey);
    }
    return true;
  } catch {
    return false;
  }
}

export async function dispatchUnreadLocalAlerts(notifications = []) {
  if (!Array.isArray(notifications) || notifications.length === 0) {
    return 0;
  }

  const permission = await getNotificationPermissionState();
  if (!permission.granted) {
    return 0;
  }

  let sentCount = 0;
  for (const item of notifications) {
    if (!item || item.read || !item.id) {
      continue;
    }
    if (scheduledNotificationIds.has(item.id)) {
      continue;
    }
    const ok = await sendLocalNotification({
      id: item.id,
      title: item.title,
      body: item.message,
      data: item.data || {},
    });
    if (ok) {
      sentCount += 1;
    }
    if (sentCount >= 3) {
      break;
    }
  }
  return sentCount;
}
