import { useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import PasswordField from '../components/PasswordField';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const {
    session,
    studentSession,
    adminSession,
    isRestoring,
    completePasswordChange,
    signOut,
    signOutStudent,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (isRestoring) {
    return (
      <SafeAreaView style={styles.loadingContainer} edges={['top', 'bottom']}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </SafeAreaView>
    );
  }

  if (adminSession?.user?.role === 'admin') {
    return <Redirect href="/admin-portal/dashboard" />;
  }

  const activeSession =
    studentSession?.user?.role === 'student'
      ? studentSession
      : session?.user?.role === 'teacher'
        ? session
        : null;

  if (!activeSession) {
    return <Redirect href="/" />;
  }

  const activeRole = activeSession.user.role;
  const dashboardRoute =
    activeRole === 'student' ? '/student-dashboard' : '/teacher-dashboard';

  const handleBackToDashboard = () => {
    if (isSubmitting) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(dashboardRoute);
    }
  };

  const handleSignOut = async () => {
    if (isSubmitting) {
      return;
    }
    if (activeRole === 'student') {
      await signOutStudent();
    } else {
      await signOut();
    }
    router.replace('/');
  };

  const handleUpdatePassword = async () => {
    if (isSubmitting) {
      return;
    }

    if (!currentPassword || !newPassword || !confirmPassword) {
      setErrorMessage('Please complete all password fields.');
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword === currentPassword) {
      setErrorMessage('New password must be different from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    setErrorMessage('');
    setIsSubmitting(true);

    try {
      const updated = await completePasswordChange({
        currentPassword,
        newPassword,
      });
      const nextRoute =
        updated?.user?.role === 'student' ? '/student-dashboard' : '/teacher-dashboard';
      router.replace(nextRoute);
    } catch (error) {
      setErrorMessage(
        error?.message || 'Unable to update your password. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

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
            isCompact && styles.scrollContentCompact,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.topRow}>
            <Pressable
              onPress={handleBackToDashboard}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Back to Dashboard"
              style={({ pressed }) => [
                styles.logoutPill,
                pressed && styles.logoutPillPressed,
              ]}
            >
              <Text style={styles.logoutPillText}>‹ Back</Text>
            </Pressable>

            <Pressable
              onPress={handleSignOut}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Log Out"
              style={({ pressed }) => [
                styles.logoutPill,
                pressed && styles.logoutPillPressed,
              ]}
            >
              <Text style={styles.logoutPillText}>Log Out</Text>
            </Pressable>
          </View>

          <View style={[styles.headerSection, isCompact && styles.headerSectionCompact]}>
            <AverraLogo compact={isCompact} />

            <View style={[styles.badgePill, { marginTop: SPACING.md }]}>
              <Text style={styles.badgeText}>Account Security</Text>
            </View>

            <Text style={[styles.heading, isCompact && styles.headingCompact]}>
              Change Your Password
            </Text>
            <Text style={styles.subtext}>
              Update your {activeRole === 'student' ? 'Student' : 'Teacher'} account password anytime.
            </Text>
          </View>

          <View style={styles.formSection}>
            {errorMessage ? (
              <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <PasswordField
              label="Current Password"
              value={currentPassword}
              onChangeText={(text) => {
                setCurrentPassword(text);
                if (errorMessage) {
                  setErrorMessage('');
                }
              }}
              placeholder="Enter current password"
              editable={!isSubmitting}
              returnKeyType="next"
            />

            <PasswordField
              label="New Password"
              value={newPassword}
              onChangeText={(text) => {
                setNewPassword(text);
                if (errorMessage) {
                  setErrorMessage('');
                }
              }}
              placeholder="At least 8 characters"
              editable={!isSubmitting}
              returnKeyType="next"
              textContentType="newPassword"
              autoComplete="new-password"
            />

            <PasswordField
              label="Confirm New Password"
              value={confirmPassword}
              onChangeText={(text) => {
                setConfirmPassword(text);
                if (errorMessage) {
                  setErrorMessage('');
                }
              }}
              placeholder="Re-enter new password"
              editable={!isSubmitting}
              returnKeyType="done"
              textContentType="newPassword"
              autoComplete="new-password"
              onSubmitEditing={handleUpdatePassword}
            />

            <Pressable
              onPress={handleUpdatePassword}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Update Password"
              style={({ pressed }) => [
                styles.submitButton,
                pressed && !isSubmitting && styles.submitButtonPressed,
                isSubmitting && styles.submitButtonDisabled,
              ]}
            >
              {isSubmitting ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                  <Text style={styles.submitButtonText}>Updating Password...</Text>
                </View>
              ) : (
                <Text style={styles.submitButtonText}>Update Password</Text>
              )}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  flex: {
    flex: 1,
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logoutPill: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  logoutPillPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
  },
  logoutPillText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  headerSection: {
    alignItems: 'flex-start',
    marginTop: SPACING.xl,
    marginBottom: SPACING.lg,
  },
  headerSectionCompact: {
    marginTop: SPACING.lg,
    marginBottom: SPACING.md + 4,
  },
  badgePill: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: SPACING.md,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.7,
  },
  headingCompact: {
    fontSize: 25,
  },
  subtext: {
    marginTop: SPACING.xs + 2,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
  },
  formSection: {
    width: '100%',
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md + 2,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: '#B91C1C',
  },
  submitButton: {
    width: '100%',
    height: 56,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.xs,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 4,
  },
  submitButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  submitButtonDisabled: {
    opacity: 0.75,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  submitButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
    letterSpacing: -0.2,
  },
});
