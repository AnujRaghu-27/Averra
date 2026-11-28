import { StyleSheet, Text, View } from 'react-native';
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function AverraLogo({ compact = false }) {
  const badgeSize = compact ? 38 : 44;

  return (
    <View style={styles.wrapper} accessible accessibilityLabel="Averra logo">
      <View
        style={[
          styles.halo,
          {
            width: badgeSize + 10,
            height: badgeSize + 10,
            borderRadius: (badgeSize + 10) * 0.34,
          },
        ]}
      >
        <View
          style={[
            styles.badge,
            {
              width: badgeSize,
              height: badgeSize,
              borderRadius: badgeSize * 0.3,
            },
          ]}
        >
          <View style={styles.sheen} />
          <Text style={[styles.monogram, compact && styles.monogramCompact]}>A</Text>
          <View style={styles.sparkDot} />
        </View>
      </View>

      <Text style={[styles.brandName, compact && styles.brandNameCompact]}>
        Averra
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  halo: {
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm + 4,
  },
  badge: {
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 4,
  },
  sheen: {
    position: 'absolute',
    top: -12,
    left: -12,
    width: 36,
    height: 36,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  monogram: {
    color: COLORS.textOnPrimary,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.6,
    includeFontPadding: false,
  },
  monogramCompact: {
    fontSize: 19,
  },
  sparkDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 5,
    height: 5,
    borderRadius: RADII.pill,
    backgroundColor: '#60A5FA',
  },
  brandName: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.8,
  },
  brandNameCompact: {
    fontSize: 24,
  },
});
