import { StyleSheet, Text, View } from 'react-native';
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function AverraLogo({ compact = false }) {
  const badgeSize = compact ? 68 : 78;

  return (
    <View style={styles.wrapper} accessible accessibilityLabel="Averra logo">
      <View
        style={[
          styles.halo,
          {
            width: badgeSize + 18,
            height: badgeSize + 18,
            borderRadius: (badgeSize + 18) * 0.34,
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

      <View style={styles.wordmarkRow}>
        <Text style={[styles.brandName, compact && styles.brandNameCompact]}>
          Averra
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignItems: 'center',
  },
  halo: {
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  badge: {
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    elevation: 6,
  },
  sheen: {
    position: 'absolute',
    top: -18,
    left: -18,
    width: 60,
    height: 60,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  monogram: {
    color: COLORS.textOnPrimary,
    fontSize: 38,
    fontWeight: '800',
    letterSpacing: -1,
    includeFontPadding: false,
  },
  monogramCompact: {
    fontSize: 33,
  },
  sparkDot: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 8,
    height: 8,
    borderRadius: RADII.pill,
    backgroundColor: '#60A5FA',
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandName: {
    fontSize: 40,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -1.1,
  },
  brandNameCompact: {
    fontSize: 34,
  },
});
