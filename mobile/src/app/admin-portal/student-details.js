import { useCallback, useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AdminLoadingView,
  AdminSubpageHeader,
  formatAdminDate,
  useAdminPortalGuard,
} from '../../components/AdminSubpageLayout';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

export default function AdminStudentDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const studentRecordId = Array.isArray(id) ? id[0] : id;

  const guard = useAdminPortalGuard();
  const { clearAdminSession } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [student, setStudent] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusFeedback, setStatusFeedback] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetSuccessCredential, setResetSuccessCredential] = useState(null);

  const activeToken = guard.status === 'ready' ? guard.adminSession.token : null;

  const loadStudentDetails = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!activeToken || !studentRecordId) {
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
        const data = await authService.fetchAdminStudentDetails(
          activeToken,
          studentRecordId
        );
        setStudent(data?.student || null);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearAdminSession();
          return;
        }
        setErrorMessage(
          error?.message || 'Unable to load Student account details.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [activeToken, clearAdminSession, studentRecordId]
  );

  useEffect(() => {
    loadStudentDetails();
  }, [loadStudentDetails]);

  if (guard.status === 'loading') {
    return <AdminLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const executeStatusChange = async (nextActive) => {
    if (!student || isUpdatingStatus || isResettingPassword) {
      return;
    }

    setErrorMessage('');
    setStatusFeedback('');
    setIsUpdatingStatus(true);

    try {
      const response = nextActive
        ? await authService.activateAdminStudent(activeToken, student.id)
        : await authService.deactivateAdminStudent(activeToken, student.id);

      if (response?.student) {
        setStudent(response.student);
      }
      setStatusFeedback(
        nextActive
          ? `${student.name}'s account has been activated.`
          : `${student.name}'s account has been deactivated.`
      );
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(error?.message || 'Unable to update Student account status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const confirmStatusChange = () => {
    if (!student || isUpdatingStatus || isResettingPassword) {
      return;
    }
    const willActivate = student.status !== 'active';
    Alert.alert(
      willActivate ? 'Activate Student Account?' : 'Deactivate Student Account?',
      willActivate
        ? `${student.name} (${student.studentId}) will regain access to Student Login and protected endpoints.`
        : `${student.name} (${student.studentId}) will be blocked from Student Login and all protected endpoints.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: willActivate ? 'Activate' : 'Deactivate',
          style: willActivate ? 'default' : 'destructive',
          onPress: () => executeStatusChange(willActivate),
        },
      ]
    );
  };

  const executeResetPassword = async () => {
    if (!student || isResettingPassword || isUpdatingStatus) {
      return;
    }

    setErrorMessage('');
    setStatusFeedback('');
    setIsResettingPassword(true);

    try {
      const response = await authService.resetAdminStudentPassword(
        activeToken,
        student.id
      );

      if (response?.student) {
        setStudent(response.student);
      }
      if (response?.initialPassword) {
        setResetSuccessCredential({
          studentId: student.studentId,
          initialPassword: response.initialPassword,
        });
      }
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(
        error?.message || 'Unable to reset Student password right now.'
      );
    } finally {
      setIsResettingPassword(false);
    }
  };

  const confirmResetPassword = () => {
    if (!student || isResettingPassword || isUpdatingStatus) {
      return;
    }
    Alert.alert(
      'Reset Student Password?',
      `Generate a new initial password from ${student.studentId} without the email domain? The previous password will stop working immediately.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Password',
          onPress: executeResetPassword,
        },
      ]
    );
  };

  const isStudentInactive = student && student.status !== 'active';
  const createdText =
    formatAdminDate(student?.createdAt, { includeTime: true }) || 'Unavailable';
  const updatedText =
    formatAdminDate(student?.updatedAt, { includeTime: true }) || 'Unavailable';
  const actionsDisabled = isUpdatingStatus || isResettingPassword;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
          isCompact && styles.scrollContentCompact,
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadStudentDetails({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <AdminSubpageHeader
          backLabel="Students"
          onBack={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/admin-portal/students');
            }
          }}
          showSectionStrip={false}
        />

        <View style={styles.titleBlock}>
          <View style={styles.sectionBadge}>
            <Text style={styles.sectionBadgeText}>Student Profile</Text>
          </View>
          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            Account Details
          </Text>
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{errorMessage}</Text>
            {studentRecordId ? (
              <Pressable
                onPress={() => loadStudentDetails()}
                accessibilityRole="button"
                accessibilityLabel="Retry loading Student details"
                style={({ pressed }) => [
                  styles.retryButton,
                  pressed && styles.retryButtonPressed,
                ]}
              >
                <Text style={styles.retryButtonText}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {statusFeedback ? (
          <View style={styles.successBanner} accessibilityLiveRegion="polite">
            <Text style={styles.successText}>{statusFeedback}</Text>
          </View>
        ) : null}

        {resetSuccessCredential ? (
          <View style={styles.resetConfirmationCard} accessibilityLiveRegion="polite">
            <View style={styles.confirmationHeader}>
              <Text style={styles.confirmationTitle}>Password Reset Complete</Text>
              <Pressable
                onPress={() => setResetSuccessCredential(null)}
                accessibilityRole="button"
                accessibilityLabel="Dismiss reset password notice"
                style={({ pressed }) => [
                  styles.dismissButton,
                  pressed && styles.dismissButtonPressed,
                ]}
              >
                <Text style={styles.dismissButtonText}>Dismiss</Text>
              </Pressable>
            </View>
            <Text style={styles.confirmationHint}>
              Share this newly generated initial password with the Student now. It will not be shown again once dismissed.
            </Text>
            <View style={styles.credentialBox}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Student ID</Text>
                <Text style={styles.detailValue}>{resetSuccessCredential.studentId}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>New Initial Password</Text>
                <Text style={styles.secretValue} selectable>
                  {resetSuccessCredential.initialPassword}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.inlineLoader}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.inlineLoaderText}>Loading Student details...</Text>
          </View>
        ) : student ? (
          <>
            <View style={styles.profileCard}>
              <View style={styles.profileHeaderRow}>
                <Text style={styles.studentName}>{student.name}</Text>
                <View
                  style={[
                    styles.statusBadge,
                    isStudentInactive && styles.statusBadgeInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isStudentInactive && styles.statusBadgeTextInactive,
                    ]}
                  >
                    {isStudentInactive ? 'Inactive' : 'Active'}
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Student ID</Text>
                <Text style={styles.detailValue}>{student.studentId}</Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Institutional Email</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {student.email}
                </Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Account Status</Text>
                <Text style={styles.detailValue}>
                  {isStudentInactive ? 'Inactive' : 'Active'}
                </Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Created</Text>
                <Text style={styles.detailValue}>{createdText}</Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Last Updated</Text>
                <Text style={styles.detailValue}>{updatedText}</Text>
              </View>
            </View>

            <View style={styles.actionsStack}>
              <Pressable
                onPress={confirmResetPassword}
                disabled={actionsDisabled}
                accessibilityRole="button"
                accessibilityLabel="Reset Student Password"
                style={({ pressed }) => [
                  styles.primaryActionButton,
                  pressed && !actionsDisabled && styles.primaryActionPressed,
                  actionsDisabled && styles.actionDisabled,
                ]}
              >
                {isResettingPassword ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                    <Text style={styles.primaryActionText}>Resetting Password...</Text>
                  </View>
                ) : (
                  <Text style={styles.primaryActionText}>Reset Password</Text>
                )}
              </Pressable>

              <Pressable
                onPress={confirmStatusChange}
                disabled={actionsDisabled}
                accessibilityRole="button"
                accessibilityLabel={
                  isStudentInactive ? 'Activate Student Account' : 'Deactivate Student Account'
                }
                style={({ pressed }) => [
                  isStudentInactive
                    ? styles.activateButton
                    : styles.deactivateButton,
                  pressed && !actionsDisabled && styles.secondaryActionPressed,
                  actionsDisabled && styles.actionDisabled,
                ]}
              >
                {isUpdatingStatus ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator
                      size="small"
                      color={isStudentInactive ? COLORS.primary : '#B91C1C'}
                    />
                    <Text
                      style={
                        isStudentInactive
                          ? styles.activateButtonText
                          : styles.deactivateButtonText
                      }
                    >
                      Updating Status...
                    </Text>
                  </View>
                ) : (
                  <Text
                    style={
                      isStudentInactive
                        ? styles.activateButtonText
                        : styles.deactivateButtonText
                    }
                  >
                    {isStudentInactive ? 'Activate Account' : 'Deactivate Account'}
                  </Text>
                )}
              </Pressable>
            </View>
          </>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Student account unavailable</Text>
            <Text style={styles.emptySubtitle}>
              This account could not be found or is no longer accessible.
            </Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  ambientTopRight: {
    position: 'absolute',
    top: -140,
    right: -120,
    width: 320,
    height: 320,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    opacity: 0.4,
  },
  ambientBottomLeft: {
    position: 'absolute',
    bottom: -150,
    left: -130,
    width: 300,
    height: 300,
    borderRadius: RADII.pill,
    backgroundColor: '#E0E7FF',
    opacity: 0.35,
  },
  scrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  scrollContentCompact: {
    paddingTop: SPACING.sm + 4,
    paddingBottom: SPACING.lg,
  },
  titleBlock: {
    marginTop: SPACING.xs,
    marginBottom: SPACING.lg,
  },
  sectionBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: SPACING.sm + 2,
  },
  sectionBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 27,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headingCompact: {
    fontSize: 24,
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    color: '#B91C1C',
  },
  retryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  retryButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  successBanner: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  successText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.primary,
  },
  resetConfirmationCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.xl,
    padding: SPACING.md + 2,
    marginBottom: SPACING.md + 2,
  },
  confirmationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  confirmationTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
  },
  dismissButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  dismissButtonPressed: {
    backgroundColor: COLORS.accentSoft,
  },
  dismissButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  confirmationHint: {
    marginTop: 6,
    marginBottom: SPACING.sm + 4,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  credentialBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md - 2,
  },
  inlineLoader: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    gap: SPACING.sm + 2,
  },
  inlineLoaderText: {
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  profileCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  profileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  studentName: {
    flex: 1,
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.4,
  },
  statusBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  statusBadgeInactive: {
    backgroundColor: '#F1F5F9',
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  statusBadgeTextInactive: {
    color: COLORS.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.md,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.xs + 2,
  },
  detailLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  detailValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  secretValue: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
  },
  actionsStack: {
    gap: SPACING.sm + 2,
  },
  primaryActionButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 3,
  },
  primaryActionPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  primaryActionText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
  activateButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activateButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.primary,
  },
  deactivateButton: {
    width: '100%',
    height: 54,
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deactivateButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#B91C1C',
  },
  secondaryActionPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.985 }],
  },
  actionDisabled: {
    opacity: 0.7,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
});
