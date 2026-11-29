import { useCallback, useEffect, useState } from 'react';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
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
import PasswordField from '../../components/PasswordField';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

export default function AdminTeacherDetailsScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const teacherRecordId = Array.isArray(id) ? id[0] : id;

  const guard = useAdminPortalGuard();
  const { clearAdminSession } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [teacher, setTeacher] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusFeedback, setStatusFeedback] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  // Reset Password modal + one-time confirmation state
  const [isResetModalVisible, setIsResetModalVisible] = useState(false);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [resetFormError, setResetFormError] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetSuccessCredential, setResetSuccessCredential] = useState(null);

  const activeToken = guard.status === 'ready' ? guard.adminSession.token : null;

  const loadTeacherDetails = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!activeToken || !teacherRecordId) {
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
        const data = await authService.fetchAdminTeacherDetails(
          activeToken,
          teacherRecordId
        );
        setTeacher(data?.teacher || null);
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearAdminSession();
          return;
        }
        setErrorMessage(
          error?.message || 'Unable to load Teacher account details.'
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [activeToken, clearAdminSession, teacherRecordId]
  );

  useEffect(() => {
    loadTeacherDetails();
  }, [loadTeacherDetails]);

  if (guard.status === 'loading') {
    return <AdminLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const executeStatusChange = async (nextActive) => {
    if (!teacher || isUpdatingStatus) {
      return;
    }

    setErrorMessage('');
    setStatusFeedback('');
    setIsUpdatingStatus(true);

    try {
      const response = nextActive
        ? await authService.activateAdminTeacher(activeToken, teacher.id)
        : await authService.deactivateAdminTeacher(activeToken, teacher.id);

      if (response?.teacher) {
        setTeacher(response.teacher);
      }
      setStatusFeedback(
        nextActive
          ? `${teacher.name}'s account has been activated.`
          : `${teacher.name}'s account has been deactivated.`
      );
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(error?.message || 'Unable to update Teacher account status.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const confirmStatusChange = () => {
    if (!teacher || isUpdatingStatus) {
      return;
    }
    const willActivate = teacher.status !== 'active';
    Alert.alert(
      willActivate ? 'Activate Teacher Account?' : 'Deactivate Teacher Account?',
      willActivate
        ? `${teacher.name} (${teacher.teacherId}) will regain access to Teacher Login and protected endpoints.`
        : `${teacher.name} (${teacher.teacherId}) will be blocked from Teacher Login and all protected endpoints.`,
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

  const openResetModal = () => {
    setResetFormError('');
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setIsResetModalVisible(true);
  };

  const closeResetModal = () => {
    if (isResettingPassword) {
      return;
    }
    setIsResetModalVisible(false);
    setResetFormError('');
  };

  const handleResetPassword = async () => {
    if (!teacher || isResettingPassword) {
      return;
    }

    if (!newPasswordInput || !confirmPasswordInput) {
      setResetFormError('Please enter and confirm the new initial password.');
      return;
    }

    if (newPasswordInput.length < 8) {
      setResetFormError('New initial password must be at least 8 characters long.');
      return;
    }

    if (newPasswordInput !== confirmPasswordInput) {
      setResetFormError('Password confirmation does not match.');
      return;
    }

    setResetFormError('');
    setStatusFeedback('');
    setIsResettingPassword(true);

    try {
      const assignedPassword = newPasswordInput;
      const response = await authService.resetAdminTeacherPassword(
        activeToken,
        teacher.id,
        { newPassword: assignedPassword }
      );

      if (response?.teacher) {
        setTeacher(response.teacher);
      }

      setIsResetModalVisible(false);
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      setResetSuccessCredential({
        teacherId: teacher.teacherId,
        password: assignedPassword,
      });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        setIsResetModalVisible(false);
        await clearAdminSession();
        return;
      }
      setResetFormError(
        error?.message || 'Unable to reset Teacher password right now.'
      );
    } finally {
      setIsResettingPassword(false);
    }
  };

  const isTeacherInactive = teacher && teacher.status !== 'active';
  const createdText =
    formatAdminDate(teacher?.createdAt, { includeTime: true }) || 'Unavailable';
  const updatedText =
    formatAdminDate(teacher?.updatedAt, { includeTime: true }) || 'Unavailable';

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
            onRefresh={() => loadTeacherDetails({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      >
        <AdminSubpageHeader
          backLabel="Teachers"
          onBack={() => {
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/admin-portal/teachers');
            }
          }}
          showSectionStrip={false}
        />

        <View style={styles.titleBlock}>
          <View style={styles.sectionBadge}>
            <Text style={styles.sectionBadgeText}>Teacher Profile</Text>
          </View>
          <Text style={[styles.heading, isCompact && styles.headingCompact]}>
            Account Details
          </Text>
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{errorMessage}</Text>
            {teacherRecordId ? (
              <Pressable
                onPress={() => loadTeacherDetails()}
                accessibilityRole="button"
                accessibilityLabel="Retry loading Teacher details"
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
              Share this newly assigned password with the Teacher now. It will not be shown again once dismissed.
            </Text>
            <View style={styles.credentialBox}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Teacher ID</Text>
                <Text style={styles.detailValue}>{resetSuccessCredential.teacherId}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>New Password</Text>
                <Text style={styles.secretValue} selectable>
                  {resetSuccessCredential.password}
                </Text>
              </View>
            </View>
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.inlineLoader}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.inlineLoaderText}>Loading Teacher details...</Text>
          </View>
        ) : teacher ? (
          <>
            <View style={styles.profileCard}>
              <View style={styles.profileHeaderRow}>
                <Text style={styles.teacherName}>{teacher.name}</Text>
                <View
                  style={[
                    styles.statusBadge,
                    isTeacherInactive && styles.statusBadgeInactive,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusBadgeText,
                      isTeacherInactive && styles.statusBadgeTextInactive,
                    ]}
                  >
                    {isTeacherInactive ? 'Inactive' : 'Active'}
                  </Text>
                </View>
              </View>

              <View style={styles.divider} />

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Teacher ID</Text>
                <Text style={styles.detailValue}>{teacher.teacherId}</Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Institutional Email</Text>
                <Text style={styles.detailValue} numberOfLines={1}>
                  {teacher.email}
                </Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Account Status</Text>
                <Text style={styles.detailValue}>
                  {isTeacherInactive ? 'Inactive' : 'Active'}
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
                onPress={openResetModal}
                disabled={isUpdatingStatus}
                accessibilityRole="button"
                accessibilityLabel="Reset Teacher Password"
                style={({ pressed }) => [
                  styles.primaryActionButton,
                  pressed && !isUpdatingStatus && styles.primaryActionPressed,
                ]}
              >
                <Text style={styles.primaryActionText}>Reset Password</Text>
              </Pressable>

              <Pressable
                onPress={confirmStatusChange}
                disabled={isUpdatingStatus}
                accessibilityRole="button"
                accessibilityLabel={
                  isTeacherInactive ? 'Activate Teacher Account' : 'Deactivate Teacher Account'
                }
                style={({ pressed }) => [
                  isTeacherInactive
                    ? styles.activateButton
                    : styles.deactivateButton,
                  pressed && !isUpdatingStatus && styles.secondaryActionPressed,
                  isUpdatingStatus && styles.actionDisabled,
                ]}
              >
                {isUpdatingStatus ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator
                      size="small"
                      color={isTeacherInactive ? COLORS.primary : '#B91C1C'}
                    />
                    <Text
                      style={
                        isTeacherInactive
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
                      isTeacherInactive
                        ? styles.activateButtonText
                        : styles.deactivateButtonText
                    }
                  >
                    {isTeacherInactive ? 'Activate Account' : 'Deactivate Account'}
                  </Text>
                )}
              </Pressable>
            </View>
          </>
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Teacher account unavailable</Text>
            <Text style={styles.emptySubtitle}>
              This account could not be found or is no longer accessible.
            </Text>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={isResetModalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeResetModal}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            style={styles.modalFlex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Reset Teacher Password</Text>
                <Pressable
                  onPress={closeResetModal}
                  disabled={isResettingPassword}
                  accessibilityRole="button"
                  accessibilityLabel="Close Reset Password dialog"
                  hitSlop={8}
                >
                  <Text style={styles.modalCloseText}>Cancel</Text>
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.modalSubtext}>
                  Assign a new initial password for {teacher?.name} ({teacher?.teacherId}).
                </Text>

                {resetFormError ? (
                  <View style={styles.modalErrorBanner} accessibilityLiveRegion="polite">
                    <Text style={styles.errorText}>{resetFormError}</Text>
                  </View>
                ) : null}

                <PasswordField
                  label="New Initial Password"
                  value={newPasswordInput}
                  onChangeText={(val) => {
                    setNewPasswordInput(val);
                    if (resetFormError) setResetFormError('');
                  }}
                  placeholder="At least 8 characters"
                  editable={!isResettingPassword}
                  returnKeyType="next"
                  textContentType="newPassword"
                  autoComplete="new-password"
                />

                <PasswordField
                  label="Confirm New Password"
                  value={confirmPasswordInput}
                  onChangeText={(val) => {
                    setConfirmPasswordInput(val);
                    if (resetFormError) setResetFormError('');
                  }}
                  placeholder="Re-enter new password"
                  editable={!isResettingPassword}
                  returnKeyType="done"
                  onSubmitEditing={handleResetPassword}
                />

                <Pressable
                  onPress={handleResetPassword}
                  disabled={isResettingPassword}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm Password Reset"
                  style={({ pressed }) => [
                    styles.submitModalButton,
                    pressed && !isResettingPassword && styles.primaryActionPressed,
                    isResettingPassword && styles.actionDisabled,
                  ]}
                >
                  {isResettingPassword ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                      <Text style={styles.primaryActionText}>Updating Password...</Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryActionText}>Confirm Password Reset</Text>
                  )}
                </Pressable>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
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
  modalErrorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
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
  teacherName: {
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalFlex: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  modalCard: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm + 2,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modalCloseText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
  },
  modalSubtext: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginBottom: SPACING.md,
  },
  submitModalButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.sm,
  },
});
