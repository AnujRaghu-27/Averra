import { useEffect, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADII, SPACING } from '../constants/theme';

export default function DemoCredentialsCard({
  roleTitle,
  items = [],
  footnote = 'Public testing credentials for exploring Averra in an isolated demo environment.',
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (key, value) => {
    try {
      await Clipboard.setStringAsync(String(value));
      setCopiedKey(key);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setCopiedKey('');
      }, 1500);
    } catch {
      // Clipboard unsupported in non-device test environment
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Demo Credentials</Text>
        <View style={styles.testingBadge}>
          <Text style={styles.testingBadgeText}>Testing Only</Text>
        </View>
      </View>

      <Text style={styles.subtitle}>
        {roleTitle ? `${roleTitle} test access: ` : ''}
        {footnote}
      </Text>

      <View style={styles.rowsContainer}>
        {items.map((item) => {
          const isCopied = copiedKey === item.key;
          return (
            <View key={item.key} style={styles.credentialRow}>
              <View style={styles.credentialCopy}>
                <Text style={styles.itemLabel}>{item.label}</Text>
                <Text style={styles.itemValue} selectable>
                  {item.value}
                </Text>
              </View>

              <Pressable
                onPress={() => handleCopy(item.key, item.value)}
                accessibilityRole="button"
                accessibilityLabel={`Copy ${item.label}`}
                style={({ pressed }) => [
                  styles.copyButton,
                  isCopied && styles.copyButtonDone,
                  pressed && !isCopied && styles.copyButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.copyButtonText,
                    isCopied && styles.copyButtonTextDone,
                  ]}
                >
                  {isCopied ? 'Copied' : 'Copy'}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: SPACING.lg,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  title: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  testingBadge: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  testingBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  subtitle: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    lineHeight: 17,
  },
  rowsContainer: {
    gap: 8,
    marginTop: 2,
  },
  credentialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    borderRadius: RADII.md,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  credentialCopy: {
    flex: 1,
    gap: 1,
  },
  itemLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  itemValue: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  copyButton: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  copyButtonPressed: {
    opacity: 0.75,
  },
  copyButtonDone: {
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  copyButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  copyButtonTextDone: {
    color: '#15803D',
  },
});
