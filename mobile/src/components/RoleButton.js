import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function RoleButton({
  title,
  subtitle,
  badgeLabel,
  variant = 'primary',
  onPress,
}) {
  const isPrimary = variant === 'primary';

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [
        styles.button,
        isPrimary ? styles.primaryButton : styles.secondaryButton,
        pressed && (isPrimary ? styles.primaryPressed : styles.secondaryPressed),
      ]}
    >
      <View
        style={[
          styles.iconBadge,
          isPrimary ? styles.primaryIconBadge : styles.secondaryIconBadge,
        ]}
      >
        <Text
          style={[
            styles.iconText,
            isPrimary ? styles.primaryIconText : styles.secondaryIconText,
          ]}
        >
          {badgeLabel}
        </Text>
      </View>

      <View style={styles.textGroup}>
        <Text
          style={[
            styles.title,
            isPrimary ? styles.primaryTitle : styles.secondaryTitle,
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            style={[
              styles.subtitle,
              isPrimary ? styles.primarySubtitle : styles.secondarySubtitle,
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      <View
        style={[
          styles.chevronPill,
          isPrimary ? styles.primaryChevronPill : styles.secondaryChevronPill,
        ]}
      >
        <Text
          style={[
            styles.chevron,
            isPrimary ? styles.primaryChevron : styles.secondaryChevron,
          ]}
        >
          ›
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md + 2,
    borderRadius: RADII.lg,
  },
  primaryButton: {
    backgroundColor: COLORS.primary,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 4,
  },
  primaryPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  secondaryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
  secondaryPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.borderStrong,
    transform: [{ scale: 0.985 }],
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md - 2,
  },
  primaryIconBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  secondaryIconBadge: {
    backgroundColor: COLORS.surfaceMuted,
  },
  iconText: {
    fontSize: 17,
    fontWeight: '700',
  },
  primaryIconText: {
    color: COLORS.textOnPrimary,
  },
  secondaryIconText: {
    color: COLORS.primary,
  },
  textGroup: {
    flex: 1,
    paddingRight: SPACING.sm,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  primaryTitle: {
    color: COLORS.textOnPrimary,
  },
  secondaryTitle: {
    color: COLORS.textPrimary,
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
    lineHeight: 18,
  },
  primarySubtitle: {
    color: 'rgba(255, 255, 255, 0.82)',
  },
  secondarySubtitle: {
    color: COLORS.textSecondary,
  },
  chevronPill: {
    width: 28,
    height: 28,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryChevronPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  secondaryChevronPill: {
    backgroundColor: COLORS.background,
  },
  chevron: {
    fontSize: 19,
    fontWeight: '600',
    lineHeight: 20,
    marginTop: -2,
  },
  primaryChevron: {
    color: COLORS.textOnPrimary,
  },
  secondaryChevron: {
    color: COLORS.textSecondary,
  },
});
