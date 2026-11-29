import { useCallback, useEffect, useRef, useState } from 'react';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AdminLoadingView,
  AdminSubpageHeader,
  formatAdminDate,
  useAdminPortalGuard,
} from '../../components/AdminSubpageLayout';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

const PAGE_LIMIT = 25;
const STATUS_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Active' },
  { key: 'inactive', label: 'Inactive' },
];

export default function AdminStudentManagementScreen() {
  const router = useRouter();
  const guard = useAdminPortalGuard();
  const { clearAdminSession } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [students, setStudents] = useState([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, inactive: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasMore: false,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState('');

  // Create Student modal state (Full Name only; credentials auto-generated)
  const [isCreateModalVisible, setIsCreateModalVisible] = useState(false);
  const [fullName, setFullName] = useState('');
  const [nextPreview, setNextPreview] = useState(null);
  const [formError, setFormError] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // One-time initial credential confirmation state (cleared permanently on dismiss)
  const [createdNotice, setCreatedNotice] = useState(null);

  const activeToken = guard.status === 'ready' ? guard.adminSession.token : null;
  const latestRequestId = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadStudents = useCallback(
    async ({
      page = 1,
      append = false,
      refreshing = false,
      search = debouncedSearch,
      status = statusFilter,
    } = {}) => {
      if (!activeToken) {
        setIsLoading(false);
        setIsRefreshing(false);
        setIsLoadingMore(false);
        return;
      }

      const requestId = ++latestRequestId.current;
      if (refreshing) {
        setIsRefreshing(true);
      } else if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }

      try {
        setLoadError('');
        const data = await authService.fetchAdminStudents(activeToken, {
          search,
          status,
          page,
          limit: PAGE_LIMIT,
        });
        if (requestId !== latestRequestId.current) {
          return;
        }
        const incoming = Array.isArray(data?.students) ? data.students : [];
        setStudents((prev) => (append ? [...prev, ...incoming] : incoming));
        setSummary(
          data?.summary || {
            total: 0,
            active: 0,
            inactive: 0,
          }
        );
        if (data?.pagination) {
          setPagination(data.pagination);
        }
        if (data?.nextPreview) {
          setNextPreview(data.nextPreview);
        }
      } catch (error) {
        if (requestId !== latestRequestId.current) {
          return;
        }
        if (error?.status === 401 || error?.status === 403) {
          await clearAdminSession();
          return;
        }
        setLoadError(
          error?.message || 'Unable to load Student accounts right now.'
        );
      } finally {
        if (requestId === latestRequestId.current) {
          setIsLoading(false);
          setIsRefreshing(false);
          setIsLoadingMore(false);
        }
      }
    },
    [activeToken, clearAdminSession, debouncedSearch, statusFilter]
  );

  useFocusEffect(
    useCallback(() => {
      loadStudents({ page: 1, append: false });
    }, [loadStudents])
  );

  if (guard.status === 'loading') {
    return <AdminLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const openCreateModal = () => {
    setFormError('');
    setIsCreateModalVisible(true);
  };

  const closeCreateModal = () => {
    if (isCreating) {
      return;
    }
    setIsCreateModalVisible(false);
    setFormError('');
  };

  const handleCreateStudent = async () => {
    if (isCreating) {
      return;
    }

    const trimmedName = fullName.trim();

    if (!trimmedName) {
      setFormError('Please enter the Student full name.');
      return;
    }

    setFormError('');
    setIsCreating(true);

    try {
      const result = await authService.createAdminStudent(activeToken, {
        name: trimmedName,
      });

      setIsCreateModalVisible(false);
      setFullName('');

      if (result?.student && result?.initialPassword) {
        setCreatedNotice({
          student: result.student,
          initialPassword: result.initialPassword,
        });
      }

      await loadStudents({ page: 1, append: false });
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        setIsCreateModalVisible(false);
        await clearAdminSession();
        return;
      }
      setFormError(
        error?.message || 'Unable to create Student account. Please try again.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleLoadMore = () => {
    if (isLoading || isRefreshing || isLoadingMore || !pagination.hasMore) {
      return;
    }
    loadStudents({ page: pagination.page + 1, append: true });
  };

  const statItems = [
    { key: 'total', label: 'Total', value: summary.total },
    { key: 'active', label: 'Active', value: summary.active },
    { key: 'inactive', label: 'Inactive', value: summary.inactive },
  ];

  const hasActiveFilters = Boolean(debouncedSearch) || statusFilter !== 'all';

  const headerContent = (
    <View>
      <AdminSubpageHeader
        backLabel="Overview"
        onBack={() => router.replace('/admin-portal/dashboard')}
        activeSectionKey="students"
        onSelectSection={(item, isActive) => {
          if (!isActive) {
            router.replace(item.route);
          }
        }}
      />

      <View style={styles.titleBlock}>
        <View style={styles.sectionBadge}>
          <Text style={styles.sectionBadgeText}>Admin Module • Student Directory</Text>
        </View>
        <Text style={[styles.heading, isCompact && styles.headingCompact]}>
          Student Management
        </Text>
        <Text style={styles.subtext}>
          Create Student accounts with auto-generated IDs, inspect details, and manage status.
        </Text>
      </View>

      <View style={styles.summaryRow}>
        {statItems.map((item) => (
          <View key={item.key} style={styles.summaryCard}>
            <Text style={styles.summaryValue}>{item.value}</Text>
            <Text style={styles.summaryLabel}>{item.label}</Text>
          </View>
        ))}
      </View>

      <Pressable
        onPress={openCreateModal}
        accessibilityRole="button"
        accessibilityLabel="Create Student"
        style={({ pressed }) => [
          styles.createButton,
          pressed && styles.createButtonPressed,
        ]}
      >
        <SymbolView
          name="person.badge.plus"
          size={18}
          tintColor={COLORS.textOnPrimary}
          fallback={<Text style={styles.createPlusFallback}>+</Text>}
        />
        <Text style={styles.createButtonText}>Create Student</Text>
      </Pressable>

      {createdNotice ? (
        <View style={styles.confirmationCard} accessibilityLiveRegion="polite">
          <View style={styles.confirmationHeader}>
            <Text style={styles.confirmationTitle}>Student Account Created</Text>
            <Pressable
              onPress={() => setCreatedNotice(null)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss created student confirmation"
              style={({ pressed }) => [
                styles.dismissButton,
                pressed && styles.dismissButtonPressed,
              ]}
            >
              <Text style={styles.dismissButtonText}>Dismiss</Text>
            </Pressable>
          </View>

          <Text style={styles.confirmationHint}>
            Save or share this initial password now. It will not be shown again once dismissed.
          </Text>

          <View style={styles.credentialBox}>
            <View style={styles.credentialRow}>
              <Text style={styles.credentialLabel}>Name</Text>
              <Text style={styles.credentialValue}>{createdNotice.student.name}</Text>
            </View>
            <View style={styles.credentialRow}>
              <Text style={styles.credentialLabel}>Generated Student ID</Text>
              <Text style={styles.credentialValue}>{createdNotice.student.studentId}</Text>
            </View>
            <View style={styles.credentialRow}>
              <Text style={styles.credentialLabel}>Institutional Email</Text>
              <Text style={styles.credentialValue} numberOfLines={1}>
                {createdNotice.student.email}
              </Text>
            </View>
            <View style={styles.credentialRow}>
              <Text style={styles.credentialLabel}>Initial Password</Text>
              <Text style={styles.credentialSecret} selectable>
                {createdNotice.initialPassword}
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      <View style={styles.controlsBlock}>
        <View style={styles.searchWrapper}>
          <SymbolView
            name="magnifyingglass"
            size={16}
            tintColor={COLORS.textMuted}
            fallback={<Text style={styles.searchIconFallback}>⌕</Text>}
          />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search by name, Student ID, or email"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
          />
          {searchQuery ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
            >
              <Text style={styles.clearSearchText}>Clear</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((filter) => {
            const selected = statusFilter === filter.key;
            return (
              <Pressable
                key={filter.key}
                onPress={() => setStatusFilter(filter.key)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[styles.filterChip, selected && styles.filterChipSelected]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selected && styles.filterChipTextSelected,
                  ]}
                >
                  {filter.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {loadError ? (
        <View style={styles.errorBanner} accessibilityLiveRegion="polite">
          <Text style={styles.errorText}>{loadError}</Text>
          <Pressable
            onPress={() => loadStudents({ page: 1, append: false })}
            accessibilityRole="button"
            accessibilityLabel="Retry loading Students"
            style={({ pressed }) => [
              styles.retryButton,
              pressed && styles.retryButtonPressed,
            ]}
          >
            <Text style={styles.retryButtonText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const renderStudentItem = ({ item: student }) => {
    const isInactive = student.status !== 'active';
    const createdLabel = formatAdminDate(student.createdAt);

    return (
      <Pressable
        onPress={() =>
          router.push({
            pathname: '/admin-portal/student-details',
            params: { id: student.id },
          })
        }
        accessibilityRole="button"
        accessibilityLabel={`View details for ${student.name}`}
        style={({ pressed }) => [
          styles.studentCard,
          pressed && styles.studentCardPressed,
        ]}
      >
        <View style={styles.studentTopRow}>
          <View style={styles.studentIdentity}>
            <Text style={styles.studentName} numberOfLines={1}>
              {student.name}
            </Text>
            <Text style={styles.studentIdText}>{student.studentId}</Text>
          </View>

          <View
            style={[
              styles.statusBadge,
              isInactive && styles.statusBadgeInactive,
            ]}
          >
            <Text
              style={[
                styles.statusBadgeText,
                isInactive && styles.statusBadgeTextInactive,
              ]}
            >
              {isInactive ? 'Inactive' : 'Active'}
            </Text>
          </View>
        </View>

        <Text style={styles.studentEmail} numberOfLines={1}>
          {student.email}
        </Text>

        <View style={styles.studentFooterRow}>
          <Text style={styles.studentCreatedText}>
            {createdLabel ? `Created ${createdLabel}` : 'Created date unavailable'}
          </Text>
          <Text style={styles.cardChevron}>›</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      <FlatList
        data={students}
        keyExtractor={(item) => item.id}
        renderItem={renderStudentItem}
        ListHeaderComponent={headerContent}
        ItemSeparatorComponent={() => <View style={styles.listSeparator} />}
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.inlineLoader}>
              <ActivityIndicator size="large" color={COLORS.primary} />
              <Text style={styles.inlineLoaderText}>Loading Student accounts...</Text>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>
                {hasActiveFilters ? 'No matching Students found' : 'No Student accounts yet'}
              </Text>
              <Text style={styles.emptySubtitle}>
                {hasActiveFilters
                  ? 'Try adjusting your search query or status filter.'
                  : 'Create your first Student account to auto-generate an ID and initial password.'}
              </Text>

              {hasActiveFilters ? (
                <Pressable
                  onPress={() => {
                    setSearchQuery('');
                    setDebouncedSearch('');
                    setStatusFilter('all');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Reset filters"
                  style={({ pressed }) => [
                    styles.clearFiltersButton,
                    pressed && styles.clearFiltersButtonPressed,
                  ]}
                >
                  <Text style={styles.clearFiltersText}>Clear Filters</Text>
                </Pressable>
              ) : null}
            </View>
          )
        }
        ListFooterComponent={
          pagination.hasMore ? (
            <Pressable
              onPress={handleLoadMore}
              disabled={isLoadingMore}
              accessibilityRole="button"
              accessibilityLabel="Load more Students"
              style={({ pressed }) => [
                styles.loadMoreButton,
                pressed && !isLoadingMore && styles.clearFiltersButtonPressed,
              ]}
            >
              {isLoadingMore ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Text style={styles.clearFiltersText}>Load More Students</Text>
              )}
            </Pressable>
          ) : null
        }
        onEndReached={handleLoadMore}
        onEndReachedThreshold={0.35}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: horizontalPadding },
          isCompact && styles.scrollContentCompact,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadStudents({ page: 1, append: false, refreshing: true })}
            tintColor={COLORS.primary}
          />
        }
      />

      <Modal
        visible={isCreateModalVisible}
        animationType="slide"
        transparent
        onRequestClose={closeCreateModal}
      >
        <View style={styles.modalBackdrop}>
          <KeyboardAvoidingView
            style={styles.modalFlex}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Create Student Account</Text>
                <Pressable
                  onPress={closeCreateModal}
                  disabled={isCreating}
                  accessibilityRole="button"
                  accessibilityLabel="Close Create Student dialog"
                  hitSlop={8}
                >
                  <Text style={styles.modalCloseText}>Cancel</Text>
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.autoIdBanner}>
                  <Text style={styles.autoIdTitle}>Auto-Generated Credentials</Text>
                  <Text style={styles.autoIdText}>
                    Student ID (stuYYaNNNN) and initial password will be generated automatically on the server.
                  </Text>
                </View>

                {formError ? (
                  <View style={styles.modalErrorBanner} accessibilityLiveRegion="polite">
                    <Text style={styles.errorText}>{formError}</Text>
                  </View>
                ) : null}

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Full Name</Text>
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={styles.input}
                      value={fullName}
                      onChangeText={(val) => {
                        setFullName(val);
                        if (formError) setFormError('');
                      }}
                      placeholder="e.g. Aarav Patel"
                      placeholderTextColor={COLORS.textMuted}
                      autoCapitalize="words"
                      editable={!isCreating}
                      returnKeyType="done"
                      onSubmitEditing={handleCreateStudent}
                    />
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Student ID (Auto-Generated)</Text>
                  <View style={styles.readOnlyWrapper}>
                    <TextInput
                      style={styles.readOnlyInput}
                      value={nextPreview?.studentId || 'Auto-generated'}
                      editable={false}
                      selectTextOnFocus={false}
                      accessibilityLabel="Auto-generated Student ID"
                    />
                    <Text style={styles.readOnlyBadge}>Auto</Text>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Institutional Email (Read-Only)</Text>
                  <View style={styles.readOnlyWrapper}>
                    <TextInput
                      style={styles.readOnlyInput}
                      value={nextPreview?.email || 'Auto-generated (@averra.edu)'}
                      editable={false}
                      selectTextOnFocus={false}
                      accessibilityLabel="Auto-generated Institutional Email"
                    />
                    <Text style={styles.readOnlyBadge}>Read-only</Text>
                  </View>
                </View>

                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Initial Password (Auto-Generated)</Text>
                  <View style={styles.readOnlyWrapper}>
                    <TextInput
                      style={styles.readOnlyInput}
                      value={nextPreview?.initialPassword || 'Matches Student ID'}
                      editable={false}
                      selectTextOnFocus={false}
                      accessibilityLabel="Auto-generated Initial Password"
                    />
                    <Text style={styles.readOnlyBadge}>Auto</Text>
                  </View>
                </View>

                <Pressable
                  onPress={handleCreateStudent}
                  disabled={isCreating}
                  accessibilityRole="button"
                  accessibilityLabel="Submit Create Student"
                  style={({ pressed }) => [
                    styles.submitModalButton,
                    pressed && !isCreating && styles.createButtonPressed,
                    isCreating && styles.submitDisabled,
                  ]}
                >
                  {isCreating ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                      <Text style={styles.createButtonText}>Creating Account...</Text>
                    </View>
                  ) : (
                    <Text style={styles.createButtonText}>Create Active Student</Text>
                  )}
                </Pressable>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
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
  titleBlock: {
    marginTop: SPACING.xs,
    marginBottom: SPACING.md + 4,
  },
  sectionBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
    marginBottom: SPACING.sm + 2,
  },
  sectionBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  heading: {
    fontSize: 27,
    fontWeight: '800',
    color: COLORS.textPrimary,
    letterSpacing: -0.6,
  },
  headingCompact: {
    fontSize: 24,
  },
  subtext: {
    marginTop: SPACING.xs + 2,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: SPACING.sm + 2,
    marginBottom: SPACING.md,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingVertical: SPACING.md - 2,
    paddingHorizontal: SPACING.sm,
    alignItems: 'center',
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  summaryValue: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.primary,
  },
  summaryLabel: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  createButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    width: '100%',
    height: 52,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    marginBottom: SPACING.md + 2,
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 3,
  },
  createButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  createPlusFallback: {
    fontSize: 19,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
  createButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
  confirmationCard: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.xl,
    padding: SPACING.md + 2,
    marginBottom: SPACING.md + 2,
  },
  confirmationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  confirmationTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary,
  },
  dismissButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  dismissButtonPressed: {
    backgroundColor: COLORS.accentSoft,
  },
  dismissButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  confirmationHint: {
    marginTop: 6,
    marginBottom: SPACING.sm + 4,
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textSecondary,
  },
  credentialBox: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md - 2,
    gap: 8,
  },
  credentialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  credentialLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  credentialValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  credentialSecret: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.primary,
  },
  controlsBlock: {
    gap: SPACING.sm + 2,
    marginBottom: SPACING.md,
  },
  searchWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    height: 48,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
  },
  searchIconFallback: {
    fontSize: 16,
    color: COLORS.textMuted,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  clearSearchText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.primary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  filterChip: {
    flex: 1,
    height: 38,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterChipSelected: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterChipTextSelected: {
    color: COLORS.textOnPrimary,
  },
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  modalErrorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    color: '#B91C1C',
  },
  retryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  retryButtonPressed: {
    backgroundColor: '#FEE2E2',
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B91C1C',
  },
  inlineLoader: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    gap: SPACING.sm + 2,
  },
  inlineLoaderText: {
    fontSize: 14,
    color: COLORS.textSecondary,
  },
  listSeparator: {
    height: SPACING.sm + 2,
  },
  studentCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  studentCardPressed: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.accentSoft,
  },
  studentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  studentIdentity: {
    flex: 1,
  },
  studentName: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  studentIdText: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  statusBadge: {
    backgroundColor: COLORS.surfaceMuted,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: RADII.pill,
  },
  statusBadgeInactive: {
    backgroundColor: '#F1F5F9',
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  statusBadgeTextInactive: {
    color: COLORS.textSecondary,
  },
  studentEmail: {
    marginTop: SPACING.xs + 2,
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  studentFooterRow: {
    marginTop: SPACING.sm,
    paddingTop: SPACING.xs + 2,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  studentCreatedText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textMuted,
  },
  cardChevron: {
    fontSize: 20,
    fontWeight: '600',
    color: COLORS.textMuted,
    lineHeight: 22,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    alignItems: 'flex-start',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  clearFiltersButton: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  clearFiltersButtonPressed: {
    backgroundColor: COLORS.accentSoft,
  },
  clearFiltersText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
  },
  loadMoreButton: {
    marginTop: SPACING.md,
    alignSelf: 'center',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalFlex: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
  },
  modalCard: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: RADII.xl,
    borderTopRightRadius: RADII.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  modalCloseText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.primary,
  },
  autoIdBanner: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  autoIdTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.primary,
    marginBottom: 2,
  },
  autoIdText: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  fieldGroup: {
    marginBottom: SPACING.md,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
    marginLeft: 2,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
  },
  input: {
    flex: 1,
    height: '100%',
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  readOnlyWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    height: 50,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.lg,
    paddingHorizontal: SPACING.md,
  },
  readOnlyInput: {
    flex: 1,
    height: '100%',
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
  },
  readOnlyBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    paddingVertical: 3,
    paddingHorizontal: 8,
    overflow: 'hidden',
  },
  submitModalButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.sm,
  },
  submitDisabled: {
    opacity: 0.75,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
});
