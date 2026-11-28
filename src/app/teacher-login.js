import { useState } from 'react';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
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
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function TeacherLoginScreen() {
  const router = useRouter();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState(null);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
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
              Welcome Back, Teacher
            </Text>
          </View>

          <View style={styles.formSection}>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Email</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'email' && styles.inputWrapperFocused,
                ]}
              >
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={setEmail}
                  placeholder="teacher@averra.edu"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  textContentType="emailAddress"
                  returnKeyType="next"
                  onFocus={() => setFocusedField('email')}
                  onBlur={() => setFocusedField(null)}
                />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Password</Text>
              <View
                style={[
                  styles.inputWrapper,
                  focusedField === 'password' && styles.inputWrapperFocused,
                ]}
              >
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  placeholder="Enter your password"
                  placeholderTextColor={COLORS.textMuted}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="password"
                  textContentType="password"
                  returnKeyType="done"
                  onFocus={() => setFocusedField('password')}
                  onBlur={() => setFocusedField(null)}
                />

                <Pressable
                  onPress={() => setShowPassword((prev) => !prev)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                  style={({ pressed }) => [
                    styles.eyeButton,
                    pressed && styles.eyeButtonPressed,
                  ]}
                >
                  <SymbolView
                    name={showPassword ? 'eye.slash' : 'eye'}
                    size={20}
                    tintColor={COLORS.textSecondary}
                    fallback={
                      <Text style={styles.eyeFallback}>
                        {showPassword ? 'Hide' : 'Show'}
                      </Text>
                    }
                  />
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Forgot Password?"
                style={({ pressed }) => [
                  styles.forgotButton,
                  pressed && styles.forgotButtonPressed,
                ]}
              >
                <Text style={styles.forgotText}>Forgot Password?</Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Login"
              style={({ pressed }) => [
                styles.loginButton,
                pressed && styles.loginButtonPressed,
              ]}
            >
              <Text style={styles.loginButtonText}>Login</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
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
    marginBottom: SPACING.xl,
  },
  headerSectionCompact: {
    marginTop: SPACING.lg,
    marginBottom: SPACING.lg,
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
  formSection: {
    width: '100%',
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
  input: {
    flex: 1,
    height: '100%',
    fontSize: 16,
    color: COLORS.textPrimary,
  },
  eyeButton: {
    marginLeft: SPACING.sm,
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeButtonPressed: {
    opacity: 0.6,
  },
  eyeFallback: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.primary,
  },
  forgotButton: {
    alignSelf: 'flex-end',
    marginTop: SPACING.sm + 2,
    paddingVertical: 2,
  },
  forgotButtonPressed: {
    opacity: 0.65,
  },
  forgotText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.primary,
  },
  loginButton: {
    width: '100%',
    height: 56,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.sm,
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
  loginButtonText: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
    letterSpacing: -0.2,
  },
});
