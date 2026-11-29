import { useCallback, useEffect, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  PortalLoadingView,
  PortalSubpageHeader,
  useTeacherPortalGuard,
} from '../../components/PortalLayout';
import { PortalErrorBanner } from '../../components/PortalStatusBanner';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { useForegroundRefresh } from '../../hooks/useForegroundRefresh';
import { authService } from '../../services/authService';

const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'archived', label: 'Archived' },
];

export default function TeacherClassesScreen() {
  const router = useRouter();
  const guard = useTeacherPortalGuard();
  const { clearLocalSession } = useAuth();
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [classes, setClasses] = useState([]);
  const [counts, setCounts] = useState({ total: 0, active: 0, archived: 0 });
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Simplified Create Class modal: Subject Name + Topic only
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [topic, setTopic] = useState('');
  const [formError, setFormError] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const token = guard.status === 'ready' ? guard.teacherSession.token : null;

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 200);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadClasses = useCallback(
    async ({ refreshing = false } = {}) => {
      if (!token) {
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
        const data = await authService.fetchTeacherClasses(token, {
          status: statusFilter,
          search: debouncedSearch,
        });
        setClasses(Array.isArray(data?.classes) ? data.classes : []);
        if (data?.counts) {
          setCounts(data.counts);
        }
      } catch (error) {
        if (error?.status === 401 || error?.status === 403) {
          await clearLocalSession();
          return;
        }
        setLoadError(error?.message || 'Unable to load classes.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [clearLocalSession, debouncedSearch, statusFilter, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadClasses();
    }, [loadClasses])
  );

  useForegroundRefresh(() => loadClasses({ refreshing: true }), Boolean(token));

  if (guard.status === 'loading') {
    return <PortalLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const handleCreate = async () => {
    if (isCreating) {
      return;
    }
    if (subjectName.trim().length < 2) {
      setFormError('Subject name must be at least 2 characters.');
      return;
    }
    if (topic.trim().length < 2) {
      setFormError('Topic being taught is required.');
      return;
    }

    setFormError('');
    setIsCreating(true);
    try {
      const created = await authService.createTeacherClass(token, {
        subjectName: subjectName.trim(),
        topic: topic.trim(),
      });
      setIsModalVisible(false);
      setSubjectName('');
      setTopic('');
      await loadClasses({ refreshing: true });
      if (created?.class?.id) {
        router.push(
          `/teacher-portal/class-details?id=${encodeURIComponent(created.class.id)}`
        );
      }
    } catch (error) {
      setFormError(error?.message || 'Unable to create class.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />

      <FlatList
        data={classes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: horizontalPadding },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadClasses({ refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <PortalSubpageHeader
              backLabel="Dashboard"
              onBack={() =>
                router.canGoBack()
                  ? router.back()
                  : router.replace('/teacher-dashboard')
              }
            />

            <View style={styles.titleRow}>
              <View style={styles.titleCopy}>
                <Text style={styles.heading}>My Classes</Text>
                <Text style={styles.subtitle}>
                  {counts.active} active • {counts.archived} archived • {counts.total} total
                </Text>
              </View>

              <Pressable
                onPress={() => {
                  setFormError('');
                  setIsModalVisible(true);
                }}
                style={({ pressed }) => [
                  styles.createBtn,
                  pressed && styles.createBtnPressed,
                ]}
              >
                <Text style={styles.createBtnText}>+ New Class</Text>
              </Pressable>
            </View>

            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search by subject name or topic..."
              placeholderTextColor={COLORS.textMuted}
              style={styles.searchInput}
              autoCapitalize="none"
            />

            <View style={styles.filterRow}>
              {STATUS_FILTERS.map((item) => {
                const active = item.key === statusFilter;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setStatusFilter(item.key)}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Text
                      style={[
                        styles.filterText,
                        active && styles.filterTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <PortalErrorBanner message={loadError} onRetry={() => loadClasses()} />
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={COLORS.primary} />
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>No classes found</Text>
              <Text style={styles.emptySubtitle}>
                {debouncedSearch || statusFilter !== 'all'
                  ? 'Try adjusting your search query or status filter.'
                  : 'Create your first class to share it automatically with all students.'}
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push(
                `/teacher-portal/class-details?id=${encodeURIComponent(item.id)}`
              )
            }
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
          >
            <View style={styles.cardHeader}>
              <View style={styles.cardTitleGroup}>
                <Text style={styles.cardTitle}>{item.subjectName}</Text>
                <Text style={styles.topicText}>{item.topic}</Text>
              </View>
              <View
                style={[
                  styles.statusBadge,
                  item.status === 'archived' && styles.statusArchived,
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    item.status === 'archived' && styles.statusTextArchived,
                  ]}
                >
                  {item.status === 'archived' ? 'Archived' : 'Active'}
                </Text>
              </View>
            </View>

            <View style={styles.cardFooter}>
              <Text style={styles.footerMeta}>{item.studentsCount} students</Text>
              <Text style={styles.footerMeta}>{item.sessionsCount} sessions</Text>
              <Text style={styles.footerPercent}>
                {item.attendancePercentage === null
                  ? 'No data'
                  : `${item.attendancePercentage}% attendance`}
              </Text>
            </View>
          </Pressable>
        )}
      />

      <Modal
        visible={isModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setIsModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Create Class</Text>
            <PortalErrorBanner message={formError} />

            <View style={styles.modalField}>
              <Text style={styles.fieldLabel}>Subject Name</Text>
              <TextInput
                value={subjectName}
                onChangeText={setSubjectName}
                placeholder="e.g. Computer Networks"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                editable={!isCreating}
              />
            </View>

            <View style={styles.modalField}>
              <Text style={styles.fieldLabel}>Topic Being Taught</Text>
              <TextInput
                value={topic}
                onChangeText={setTopic}
                placeholder="e.g. TCP Congestion Control"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                editable={!isCreating}
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setIsModalVisible(false)}
                disabled={isCreating}
                style={styles.cancelBtn}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleCreate}
                disabled={isCreating}
                style={styles.submitBtn}
              >
                {isCreating ? (
                  <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                ) : (
                  <Text style={styles.submitText}>Create Class</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  ambientTopRight: {
    position: 'absolute',
    top: -130,
    right: -120,
    width: 280,
    height: 280,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    opacity: 0.35,
  },
  listContent: {
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.sm + 4,
  },
  headerBlock: {
    gap: SPACING.md,
    marginBottom: SPACING.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  titleCopy: {
    flex: 1,
    gap: 2,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
  },
  createBtn: {
    borderRadius: RADII.pill,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  createBtnPressed: {
    backgroundColor: COLORS.primaryPressed,
  },
  createBtnText: {
    color: COLORS.textOnPrimary,
    fontSize: 13.5,
    fontWeight: '700',
  },
  searchInput: {
    borderRadius: RADII.md,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterPill: {
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  filterPillActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary,
  },
  filterText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterTextActive: {
    color: COLORS.textOnPrimary,
  },
  loadingBox: {
    paddingVertical: SPACING.xl,
    alignItems: 'center',
  },
  emptyCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: COLORS.textSecondary,
    lineHeight: 19,
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
    padding: SPACING.md + 2,
    gap: 8,
  },
  cardPressed: {
    opacity: 0.85,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  cardTitleGroup: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontSize: 16.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  topicText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  statusBadge: {
    borderRadius: RADII.pill,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusArchived: {
    backgroundColor: '#F1F5F9',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#15803D',
  },
  statusTextArchived: {
    color: COLORS.textSecondary,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  footerMeta: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  footerPercent: {
    fontSize: 12.5,
    color: COLORS.primary,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  modalTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  modalField: {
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
    paddingHorizontal: SPACING.md,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  submitBtn: {
    flex: 1,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.primary,
    paddingVertical: 13,
    alignItems: 'center',
  },
  submitText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
});
