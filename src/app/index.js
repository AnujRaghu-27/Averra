import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AverraLogo from '../components/AverraLogo';
import RoleButton from '../components/RoleButton';
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function WelcomeScreen() {
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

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
        <View style={[styles.heroSection, isCompact && styles.heroSectionCompact]}>
          <View style={styles.eyebrowPill}>
            <View style={styles.eyebrowDot} />
            <Text style={styles.eyebrowText}>Averra Education</Text>
          </View>

          <AverraLogo compact={isCompact} />

          <Text style={[styles.tagline, isCompact && styles.taglineCompact]}>
            Thoughtful tools for modern classrooms, bringing teachers and students together.
          </Text>
        </View>

        <View style={styles.actionsSection}>
          <Text style={styles.sectionPrompt}>Choose your role</Text>

          <View style={styles.buttonStack}>
            <RoleButton
              title="Continue as Teacher"
              subtitle="Classes, lessons & student progress"
              badgeLabel="T"
              variant="primary"
            />

            <RoleButton
              title="Continue as Student"
              subtitle="Courses, assignments & resources"
              badgeLabel="S"
              variant="secondary"
            />
          </View>

          <Text style={styles.footerNote}>
            Built for clarity, focus, and effortless learning.
          </Text>
        </View>
      </View>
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
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    justifyContent: 'space-between',
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.lg,
  },
  containerCompact: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
  },
  heroSection: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: SPACING.lg,
  },
  heroSectionCompact: {
    paddingBottom: SPACING.md,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 14,
    marginBottom: SPACING.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  eyebrowDot: {
    width: 7,
    height: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    marginRight: SPACING.sm,
  },
  eyebrowText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  tagline: {
    marginTop: SPACING.sm + 4,
    fontSize: 16,
    lineHeight: 24,
    color: COLORS.textSecondary,
    textAlign: 'center',
    maxWidth: 310,
  },
  taglineCompact: {
    fontSize: 15,
    lineHeight: 22,
    maxWidth: 290,
  },
  actionsSection: {
    width: '100%',
  },
  sectionPrompt: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.3,
    marginBottom: SPACING.md - 4,
    marginLeft: 2,
  },
  buttonStack: {
    gap: SPACING.md - 2,
  },
  footerNote: {
    marginTop: SPACING.lg,
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    letterSpacing: 0.1,
  },
});
