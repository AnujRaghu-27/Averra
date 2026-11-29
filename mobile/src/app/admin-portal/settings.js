import { useCallback, useEffect, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import {
  PortalErrorBanner,
  PortalSuccessBanner,
} from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AdminSettingsScreen() {
  const router = useRouter();
  const guard = useAdminPortalGuard();
  const {
    clearAdminSession,
    updateAdminProfile,
    completePasswordChange,
    signOutAdmin,
  } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [settingsData, setSettingsData] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Edit Admin profile form
  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSuccess, setProfileSuccess] = useState('');

  // Change Admin password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');

  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const activeToken = guard.status === 'ready' ? guard.adminSession.token : null;
  const adminUser = settingsData?.admin || guard.adminSession?.user || null;

  const loadSettings = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!activeToken) {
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
        setLoadError('');
        const data = await authService.fetchAdminSettings(activeToken);
        setSettingsData(data || null);
        if (data?.admin) {
          setNameInput(data.admin.name || '');
          setEmailInput(data.admin.email || '');
        }
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearAdminSession();
          return;
        }
        setLoadError(error?.message || 'Unable to load Admin Settings.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [activeToken, clearAdminSession]
  );

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (guard.adminSession?.user) {
      setNameInput((prev) => prev || guard.adminSession.user.name || '');
      setEmailInput((prev) => prev || guard.adminSession.user.email || '');
    }
  }, [guard.adminSession?.user]);

  if (guard.status === 'loading') {
    return <AdminLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const handleSaveProfile = async () => {
    if (isSavingProfile) {
      return;
    }

    const trimmedName = nameInput.trim();
    const trimmedEmail = emailInput.trim().toLowerCase();

    if (!trimmedName || trimmedName.length < 2) {
      setProfileError('Full name must be at least 2 characters.');
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setProfileError('Please enter a valid institutional email address.');
      return;
    }

    setProfileError('');
    setProfileSuccess('');
    setIsSavingProfile(true);

    try {
      const updated = await updateAdminProfile({
        name: trimmedName,
        email: trimmedEmail,
      });
      if (updated?.admin) {
        setSettingsData((prev) => (prev ? { ...prev, admin: updated.admin } : prev));
        setNameInput(updated.admin.name);
        setEmailInput(updated.admin.email);
      }
      setProfileSuccess('Administrator profile updated successfully.');
    } catch (error) {
      setProfileError(error?.message || 'Unable to save profile changes.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleChangePassword = async () => {
    if (isChangingPassword) {
      return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError('Please fill in all password fields.');
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword === currentPassword) {
      setPasswordError('New password must differ from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setPasswordError('');
    setPasswordSuccess('');
    setIsChangingPassword(true);

    try {
      await completePasswordChange({
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Admin password updated and session refreshed.');
    } catch (error) {
      setPasswordError(error?.message || 'Unable to change Admin password.');
    } finally {
      setIsChangingPassword(false);
    }
  };

  const confirmLogout = () => {
    if (isLoggingOut) {
      return;
    }
    Alert.alert(
      'Sign Out of Admin Portal',
      'Your Admin session will be revoked on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log Out',
          style: 'destructive',
          onPress: async () => {
            setIsLoggingOut(true);
            try {
              await signOutAdmin();
              router.replace('/');
            } finally {
              setIsLoggingOut(false);
            }
          },
        },
      ]
    );
  };

  const policy = settingsData?.policy || null;
  const counts = settingsData?.counts || null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingHorizontal: horizontalPadding },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadSettings({ refreshing: true })}
              tintColor={COLORS.primary}
            />
          }
        >
          <AdminSubpageHeader
            backLabel="Overview"
            onBack={() =>
              router.canGoBack()
                ? router.back()
                : router.replace('/admin-portal/dashboard')
            }
            activeSectionKey="settings"
            onSelectSection={(item, isActive) => {
              if (!isActive) {
                router.replace(item.route);
              }
            }}
          />

          <View style={styles.titleBlock}>
            <View style={styles.modulePill}>
              <Text style={styles.modulePillText}>Admin Module • Settings</Text>
            </View>
            <Text style={styles.heading}>Admin Settings</Text>
            <Text style={styles.subtitle}>
              Manage your Administrator profile, security credentials, and institution defaults.
            </Text>
          </View>

          <PortalErrorBanner message={loadError} onRetry={() => loadSettings()} />

          {isLoading && !adminUser ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={COLORS.primary} />
            </View>
          ) : null}

          {adminUser ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Account Overview</Text>
              <DetailRow label="Admin ID" value={adminUser.adminId || 'ADM-001'} />
              <DetailRow label="Role" value="Administrator" />
              <DetailRow
                label="Account Status"
                value={adminUser.status === 'active' ? 'Active' : adminUser.status}
                highlight
              />
              <DetailRow
                label="Created"
                value={formatAdminDate(adminUser.createdAt) || 'Unavailable'}
              />
              <DetailRow
                label="Last Login"
                value={
                  formatAdminDate(adminUser.lastLoginAt, { includeTime: true }) ||
                  'Current Session'
                }
              />
            </View>
          ) : null}

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Profile Details</Text>
            <PortalErrorBanner message={profileError} />
            <PortalSuccessBanner
              message={profileSuccess}
              onDismiss={() => setProfileSuccess('')}
            />

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Full Name</Text>
              <TextInput
                value={nameInput}
                onChangeText={setNameInput}
                placeholder="Administrator Name"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                autoCapitalize="words"
                editable={!isSavingProfile}
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>Institutional Email</Text>
              <TextInput
                value={emailInput}
                onChangeText={setEmailInput}
                placeholder="admin@averra.edu"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                autoCapitalize="none"
                keyboardType="email-address"
                editable={!isSavingProfile}
              />
            </View>

            <Pressable
              onPress={handleSaveProfile}
              disabled={isSavingProfile}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && !isSavingProfile && styles.primaryButtonPressed,
                isSavingProfile && styles.buttonDisabled,
              ]}
            >
              {isSavingProfile ? (
                <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
              ) : (
                <Text style={styles.primaryButtonText}>Save Profile Changes</Text>
              )}
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Change Admin Password</Text>
            <PortalErrorBanner message={passwordError} />
            <PortalSuccessBanner
              message={passwordSuccess}
              onDismiss={() => setPasswordSuccess('')}
            />

            <PasswordField
              label="Current Password"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              placeholder="Enter current password"
              editable={!isChangingPassword}
            />
            <PasswordField
              label="New Password"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="Minimum 8 characters"
              editable={!isChangingPassword}
            />
            <PasswordField
              label="Confirm New Password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              placeholder="Re-enter new password"
              editable={!isChangingPassword}
            />

            <Pressable
              onPress={handleChangePassword}
              disabled={isChangingPassword}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && !isChangingPassword && styles.primaryButtonPressed,
                isChangingPassword && styles.buttonDisabled,
              ]}
            >
              {isChangingPassword ? (
                <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
              ) : (
                <Text style={styles.primaryButtonText}>Update Password</Text>
              )}
            </Pressable>
          </View>

          {policy ? (
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Institution Policy</Text>
              <DetailRow label="Email Domain" value={`@${policy.institutionDomain}`} />
              <DetailRow label="Next Student ID" value={policy.nextStudentIdPreview} />
              <DetailRow label="Min Password Length" value={`${policy.passwordMinLength} characters`} />
              {counts ? (
                <DetailRow
                  label="Registered Accounts"
                  value={`${counts.admins} Admin • ${counts.teachers} Teachers • ${counts.students} Students`}
                />
              ) : null}
            </View>
          ) : null}

          <Pressable
            onPress={confirmLogout}
            disabled={isLoggingOut}
            style={({ pressed }) => [
              styles.logoutButton,
              pressed && !isLoggingOut && styles.logoutButtonPressed,
            ]}
          >
            {isLoggingOut ? (
              <ActivityIndicator size="small" color="#B91C1C" />
            ) : (
              <Text style={styles.logoutText}>Secure Log Out</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function DetailRow({ label, value, highlight = false }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, highlight && styles.detailValueHighlight]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  ambientTopRight: {
    position: 'absolute',
    top: -140,
    right: -120,
    width: 300,
    height: 300,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    opacity: 0.35,
  },
  ambientBottomLeft: {
    position: 'absolute',
    bottom: -150,
    left: -130,
    width: 280,
    height: 280,
    borderRadius: RADII.pill,
    backgroundColor: '#E0E7FF',
    opacity: 0.3,
  },
  scrollContent: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  titleBlock: {
    gap: SPACING.xs,
  },
  modulePill: {
    alignSelf: 'flex-start',
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  modulePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 20,
  },
  loadingBox: {
    paddingVertical: SPACING.lg,
    alignItems: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    gap: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.04,
    shadowRadius: 16,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 16.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  detailLabel: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 13.5,
    color: COLORS.textPrimary,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  detailValueHighlight: {
    color: '#15803D',
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    borderRadius: RADII.md,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  primaryButton: {
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
  },
  buttonDisabled: {
    opacity: 0.65,
  },
  primaryButtonText: {
    color: COLORS.textOnPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  logoutButton: {
    borderRadius: RADII.lg,
    borderWidth: 1.5,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  logoutText: {
    color: '#B91C1C',
    fontSize: 15,
    fontWeight: '700',
  },
});
