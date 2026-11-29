import { useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import DemoCredentialsCard from '../components/DemoCredentialsCard';
import PasswordField from '../components/PasswordField';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function StudentLoginScreen() {
  const router = useRouter();
  const { session, studentSession, adminSession, isRestoring, signInStudent } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [focusedField, setFocusedField] = useState(null);
  const [showForgotInfo, setShowForgotInfo] = useState(false);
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

  if (session?.user?.role === 'teacher') {
    return <Redirect href="/teacher-dashboard" />;
  }

  if (studentSession?.user?.role === 'student') {
    return <Redirect href="/student-dashboard" />;
  }

  const handleBack = () => {
    if (isSubmitting) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  const handleLogin = async () => {
    if (isSubmitting) {
      return;
    }

    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || !password) {
      setErrorMessage('Please enter your Student ID or institutional email and password.');
      return;
    }

    setErrorMessage('');
    setIsSubmitting(true);

    try {
      await signInStudent({
        identifier: trimmedIdentifier,
        password,
      });

      router.replace('/student-dashboard');
    } catch (error) {
      setErrorMessage(
        error?.message || 'Unable to sign in right now. Please try again.'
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
              onPress={handleBack}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Back to Welcome Screen"
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.backButtonPressed,
              ]}
            >
              <SymbolView
                name="chevron.left"
                size={15}
                weight="semibold"
                tintColor={COLORS.textPrimary}
                fallback={<Text style={styles.backFallback}>‹</Text>}
              />
              <Text style={styles.backText}>Back</Text>
            </Pressable>
          </View>

          <View style={[styles.headerSection, isCompact && styles.headerSectionCompact]}>
            <AverraLogo compact={isCompact} />

            <Text style={[styles.heading, isCompact && styles.headingCompact]}>
              Student Login
            </Text>
            <Text style={styles.subtext}>
              Sign in with your Student ID or institutional email.
            </Text>
          </View>

          <View style={styles.formSection}>
            {errorMessage ? (
              <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Student ID or Institutional Email</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'identifier' && styles.inputWrapperFocused,
                  isSubmitting && styles.inputWrapperDisabled,
                ]}
              >
                <TextInput
                  style={styles.input}
                  value={identifier}
                  onChangeText={(text) => {
                    setIdentifier(text);
                    if (errorMessage) {
                      setErrorMessage('');
                    }
                  }}
                  placeholder="stu26a0001 or stu26a0001@averra.edu"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="username"
                  textContentType="username"
                  returnKeyType="next"
                  editable={!isSubmitting}
                  onFocus={() => setFocusedField('identifier')}
                  onBlur={() => setFocusedField(null)}
                />
              </View>
            </View>

            <PasswordField
              label="Password"
              value={password}
              onChangeText={(text) => {
                setPassword(text);
                if (errorMessage) {
                  setErrorMessage('');
                }
              }}
              editable={!isSubmitting}
              returnKeyType="done"
              onSubmitEditing={handleLogin}
            />

            <Pressable
              onPress={() => setShowForgotInfo((prev) => !prev)}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Forgot Password?"
              style={({ pressed }) => [
                styles.forgotButton,
                pressed && styles.forgotButtonPressed,
              ]}
            >
              <Text style={styles.forgotText}>Forgot Password?</Text>
            </Pressable>

            {showForgotInfo ? (
              <View style={styles.infoBanner}>
                <Text style={styles.infoTitle}>Password Reset Policy</Text>
                <Text style={styles.infoText}>
                  Students must contact their institution Admin to reset their password.
                </Text>
              </View>
            ) : null}

            <Pressable
              onPress={handleLogin}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Login"
              style={({ pressed }) => [
                styles.loginButton,
                pressed && !isSubmitting && styles.loginButtonPressed,
                isSubmitting && styles.loginButtonDisabled,
              ]}
            >
              {isSubmitting ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                  <Text style={styles.loginButtonText}>Signing in...</Text>
                </View>
              ) : (
                <Text style={styles.loginButtonText}>Login</Text>
              )}
            </Pressable>

            <DemoCredentialsCard
              roleTitle="Student"
              items={[
                {
                  key: 'student-id',
                  label: 'Demo Student ID',
                  value: 'stu26a0001',
                },
                {
                  key: 'student-email',
                  label: 'Institutional Email',
                  value: 'stu26a0001@averra.edu',
                },
                {
                  key: 'student-password',
                  label: 'Password',
                  value: 'Student@123',
                },
              ]}
            />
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
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md - 2,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  backButtonPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
  },
  backFallback: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginTop: -2,
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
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
  heading: {
    marginTop: SPACING.lg,
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.7,
  },
  headingCompact: {
    marginTop: SPACING.md,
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
  fieldGroup: {
    marginBottom: SPACING.md + 4,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: SPACING.sm,
    marginLeft: 2,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 54,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 1,
  },
  inputWrapperFocused: {
    borderColor: COLORS.primary,
    borderWidth: 1.5,
  },
  inputWrapperDisabled: {
    opacity: 0.7,
  },
  input: {
    flex: 1,
    height: '100%',
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  forgotButton: {
    alignSelf: 'flex-end',
    marginTop: -SPACING.sm,
    marginBottom: SPACING.md,
    paddingVertical: 4,
  },
  forgotButtonPressed: {
    opacity: 0.65,
  },
  forgotText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  infoBanner: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md + 2,
  },
  infoTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
    marginBottom: 2,
  },
  infoText: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  loginButton: {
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
  loginButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  loginButtonDisabled: {
    opacity: 0.75,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  loginButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
    letterSpacing: -0.2,
  },
});
