import { Redirect, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import { PortalErrorBanner } from '../components/PortalStatusBanner';
import RoleButton from '../components/RoleButton';
import { COLORS, RADII, SPACING } from '../constants/theme';
import { useAuth } from '../context/AuthContext';

export default function WelcomeScreen() {
  const router = useRouter();
  const {
    session,
    studentSession,
    adminSession,
    isRestoring,
    restoreError,
    retryRestore,
  } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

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

  if (studentSession?.user?.role === 'student') {
    return <Redirect href="/student-dashboard" />;
  }

  if (session?.user?.role === 'teacher') {
    return <Redirect href="/teacher-dashboard" />;
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <View
        style={[
          styles.container,
          { paddingHorizontal: horizontalPadding },
          isCompact && styles.containerCompact,
        ]}
      >
        <View style={styles.topSection}>
          <AverraLogo compact={isCompact} />

          <View style={[styles.introBlock, isCompact && styles.introBlockCompact]}>
            <Text style={[styles.heading, isCompact && styles.headingCompact]}>
              Welcome to Averra
            </Text>
            <Text style={[styles.subtext, isCompact && styles.subtextCompact]}>
              Your classroom attendance, all in one place.
            </Text>
          </View>
        </View>

        <PortalErrorBanner message={restoreError} onRetry={retryRestore} />

        <View
          style={[
            styles.actionsSection,
            isCompact && styles.actionsSectionCompact,
          ]}
        >
          <View style={styles.buttonStack}>
            <RoleButton
              title="Continue as Teacher"
              badgeLabel="T"
              variant="primary"
              onPress={() => router.push('/institution-login')}
            />

            <RoleButton
              title="Continue as Student"
              badgeLabel="S"
              variant="secondary"
              onPress={() => router.push('/student-login')}
            />
          </View>
        </View>
      </View>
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
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    paddingTop: SPACING.md,
    paddingBottom: SPACING.lg,
  },
  containerCompact: {
    paddingTop: SPACING.sm + 4,
    paddingBottom: SPACING.md,
  },
  topSection: {
    alignItems: 'flex-start',
  },
  introBlock: {
    marginTop: SPACING.xl,
  },
  introBlockCompact: {
    marginTop: SPACING.lg,
  },
  heading: {
    fontSize: 30,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.8,
  },
  headingCompact: {
    fontSize: 26,
  },
  subtext: {
    marginTop: SPACING.xs + 2,
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textSecondary,
  },
  subtextCompact: {
    fontSize: 14,
    lineHeight: 20,
  },
  actionsSection: {
    flex: 1,
    width: '100%',
    justifyContent: 'center',
    paddingBottom: SPACING.lg,
  },
  actionsSectionCompact: {
    paddingBottom: SPACING.md,
  },
  buttonStack: {
    gap: SPACING.md,
  },
});
