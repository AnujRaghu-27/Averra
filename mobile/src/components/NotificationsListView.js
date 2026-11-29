import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PortalSubpageHeader, formatPortalDate } from './PortalLayout';
import {
  NotificationPermissionCard,
  PortalErrorBanner,
  PortalSuccessBanner,
} from './PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useForegroundRefresh } from '../hooks/useForegroundRefresh';
import {
  getNotificationPermissionState,
  openSystemNotificationSettings,
  requestNotificationPermission,
} from '../services/notificationService';

export default function NotificationsListView({
  roleLabel,
  dashboardRoute,
  token,
  fetchNotifications,
  markRead,
  onAuthInvalid,
  onSelectNotification,
}) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMarking, setIsMarking] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [permissionState, setPermissionState] = useState(null);

  const loadPermission = useCallback(async () => {
    const state = await getNotificationPermissionState();
    setPermissionState(state);
  }, []);

  const loadList = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token) {
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      if (refreshing) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        setErrorMessage('');
        const data = await fetchNotifications(token);
        setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
        setUnreadCount(data?.unreadCount || 0);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await onAuthInvalid?.();
          return;
        }
        setErrorMessage(error?.message || 'Unable to load notifications.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [fetchNotifications, onAuthInvalid, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadPermission();
      loadList();
    }, [loadList, loadPermission])
  );

  useForegroundRefresh(() => {
    loadPermission();
    loadList({ refreshing: true });
  }, Boolean(token));

  useEffect(() => {
    loadPermission();
  }, [loadPermission]);

  const handleEnableNotifications = async () => {
    const next = await requestNotificationPermission();
    setPermissionState(next);
    if (next.granted) {
      setInfoMessage('Device notifications enabled.');
    }
  };

  const handleMarkAllRead = async () => {
    if (!token || isMarking || unreadCount === 0) {
      return;
    }
    setIsMarking(true);
    try {
      await markRead(token, null);
      setNotifications((prev) => prev.map((item) => ({ ...item, read: true })));
      setUnreadCount(0);
      setInfoMessage('All notifications marked as read.');
    } catch (error) {
      setErrorMessage(error?.message || 'Unable to mark notifications read.');
    } finally {
      setIsMarking(false);
    }
  };

  const handlePressItem = async (item) => {
    if (!item.read && token) {
      markRead(token, [item.id]).catch(() => {});
      setNotifications((prev) =>
        prev.map((n) => (n.id === item.id ? { ...n, read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (typeof onSelectNotification === 'function') {
      onSelectNotification(item);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />

      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadList({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <PortalSubpageHeader
              backLabel="Dashboard"
              onBack={() =>
                router.canGoBack() ? router.back() : router.replace(dashboardRoute)
              }
            />

            <View style={styles.titleRow}>
              <View style={styles.titleCopy}>
                <Text style={styles.heading}>Notifications</Text>
                <Text style={styles.subtitle}>
                  {roleLabel} alerts for classes and attendance sessions ({unreadCount} unread).
                </Text>
              </View>

              {unreadCount > 0 ? (
                <Pressable
                  onPress={handleMarkAllRead}
                  disabled={isMarking}
                  style={({ pressed }) => [
                    styles.markAllBtn,
                    pressed && styles.markAllBtnPressed,
                  ]}
                >
                  <Text style={styles.markAllText}>Mark All Read</Text>
                </Pressable>
              ) : null}
            </View>

            <NotificationPermissionCard
              permissionState={permissionState}
              onEnable={handleEnableNotifications}
              onOpenSettings={openSystemNotificationSettings}
            />

            <PortalErrorBanner message={errorMessage} onRetry={() => loadList()} />
            <PortalSuccessBanner
              message={infoMessage}
              onDismiss={() => setInfoMessage('')}
            />
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.emptyBox}>
              <ActivityIndicator size="large" color={COLORS.primary} />
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No notifications yet</Text>
              <Text style={styles.emptySubtitle}>
                Updates for live sessions, attendance marks, and class activity will appear here.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => handlePressItem(item)}
            style={({ pressed }) => [
              styles.card,
              !item.read && styles.cardUnread,
              pressed && styles.cardPressed,
            ]}
          >
            <View style={styles.cardTop}>
              <View style={styles.cardTitleRow}>
                {!item.read ? <View style={styles.unreadDot} /> : null}
                <Text style={styles.cardTitle}>{item.title}</Text>
              </View>
              <Text style={styles.timestamp}>
                {formatPortalDate(item.createdAt, { includeTime: true }) || ''}
              </Text>
            </View>
            <Text style={styles.cardBody}>{item.message}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  ambientTopRight: {
    position: 'absolute',
    top: -130,
    right: -120,
    width: 280,
    height: 280,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    opacity: 0.35,
  },
  listContent: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.sm + 4,
  },
  headerBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  titleCopy: {
    flex: 1,
    gap: 4,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  markAllBtn: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  markAllBtnPressed: {
    opacity: 0.75,
  },
  markAllText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  emptyBox: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
  },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: 6,
  },
  cardUnread: {
    borderColor: COLORS.accentSoft,
    backgroundColor: '#F8FAFF',
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.primary,
  },
  cardTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flex: 1,
  },
  timestamp: {
    fontSize: 11.5,
    color: COLORS.textMuted,
  },
  cardBody: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
});
