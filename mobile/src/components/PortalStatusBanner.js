import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADII, SPACING } from '../constants/theme';

export function PortalErrorBanner({ message, onRetry, retryLabel = 'Retry' }) {
  if (!message) {
    return null;
  }
  return (
    <View style={styles.errorBanner} accessibilityLiveRegion="polite">
      <Text style={styles.errorText}>{message}</Text>
      {typeof onRetry === 'function' ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          style={({ pressed }) => [styles.retryButton, pressed && styles.retryPressed]}
        >
          <Text style={styles.retryText}>{retryLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function PortalSuccessBanner({ message, onDismiss }) {
  if (!message) {
    return null;
  }
  return (
    <View style={styles.successBanner} accessibilityLiveRegion="polite">
      <Text style={styles.successText}>{message}</Text>
      {typeof onDismiss === 'function' ? (
        <Pressable onPress={onDismiss} hitSlop={8}>
          <Text style={styles.dismissText}>Dismiss</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function NotificationPermissionCard({
  permissionState,
  onEnable,
  onOpenSettings,
}) {
  if (!permissionState || permissionState.granted) {
    return null;
  }

  const blocked =
    permissionState.status === 'denied' && permissionState.canAskAgain === false;

  return (
    <View style={styles.permissionCard}>
      <View style={styles.permissionCopy}>
        <Text style={styles.permissionTitle}>
          {blocked ? 'Notifications Are Turned Off' : 'Enable Attendance Alerts'}
        </Text>
        <Text style={styles.permissionSubtitle}>
          {blocked
            ? 'In-app alerts remain active. Open iOS Settings if you want lock-screen notifications.'
            : 'Allow notifications to receive alerts when attendance sessions open or close.'}
        </Text>
      </View>

      <Pressable
        onPress={blocked ? onOpenSettings : onEnable}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.permissionButton,
          pressed && styles.permissionButtonPressed,
        ]}
      >
        <Text style={styles.permissionButtonText}>
          {blocked ? 'Open Settings' : 'Enable'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  errorBanner: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  errorText: {
    flex: 1,
    color: '#B91C1C',
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 19,
  },
  retryButton: {
    borderRadius: RADII.pill,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  retryPressed: {
    opacity: 0.75,
  },
  retryText: {
    color: '#991B1B',
    fontSize: 12.5,
    fontWeight: '700',
  },
  successBanner: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  successText: {
    flex: 1,
    color: '#166534',
    fontSize: 13.5,
    fontWeight: '600',
    lineHeight: 19,
  },
  dismissText: {
    color: '#15803D',
    fontSize: 12.5,
    fontWeight: '700',
  },
  permissionCard: {
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: '#F0F9FF',
    padding: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  permissionCopy: {
    flex: 1,
    gap: 2,
  },
  permissionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.primary,
  },
  permissionSubtitle: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  permissionButton: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  permissionButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
  },
  permissionButtonText: {
    color: COLORS.textOnPrimary,
    fontSize: 12.5,
    fontWeight: '700',
  },
});
