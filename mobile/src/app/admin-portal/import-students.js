import { useMemo, useState } from 'react';
import { Redirect, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
import {
  AdminLoadingView,
  AdminSubpageHeader,
  useAdminPortalGuard,
} from '../../components/AdminSubpageLayout';
import { COLORS, RADII, SPACING } from '../../constants/theme';
import { useAuth } from '../../context/AuthContext';
import { authService } from '../../services/authService';

const ALLOWED_EXTENSIONS = ['.csv', '.doc', '.docx', '.pdf'];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const DOCUMENT_PICKER_TYPES = [
  'text/csv',
  'text/comma-separated-values',
  'application/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/pdf',
];

const REVIEW_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'valid', label: 'Valid' },
  { key: 'issues', label: 'Issues' },
];

function getFileExtension(name) {
  const value = String(name || '').trim().toLowerCase();
  const dotIdx = value.lastIndexOf('.');
  return dotIdx !== -1 ? value.slice(dotIdx) : '';
}

function getValidationBadgeStyle(status) {
  if (status === 'valid') {
    return {
      container: styles.badgeValid,
      text: styles.badgeValidText,
      label: 'Valid',
    };
  }
  if (status === 'duplicate') {
    return {
      container: styles.badgeDuplicate,
      text: styles.badgeDuplicateText,
      label: 'Duplicate',
    };
  }
  return {
    container: styles.badgeInvalid,
    text: styles.badgeInvalidText,
    label: 'Invalid',
  };
}

export default function AdminBulkStudentImportScreen() {
  const router = useRouter();
  const guard = useAdminPortalGuard();
  const { clearAdminSession } = useAuth();
  const { height, width } = useWindowDimensions();
  const isCompact = height < 720;
  const horizontalPadding = width < 375 ? SPACING.md + 4 : SPACING.lg;

  const [step, setStep] = useState('upload'); // 'upload' | 'review' | 'results'
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Extraction & review state
  const [isExtracting, setIsExtracting] = useState(false);
  const [fileMeta, setFileMeta] = useState(null);
  const [records, setRecords] = useState([]);
  const [reviewSummary, setReviewSummary] = useState({
    totalDetected: 0,
    validCount: 0,
    invalidCount: 0,
    duplicateCount: 0,
  });
  const [reviewFilter, setReviewFilter] = useState('all');
  const [hasPendingEdits, setHasPendingEdits] = useState(false);
  const [isRevalidating, setIsRevalidating] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState('');

  // Results & report download state
  const [importResult, setImportResult] = useState(null);
  const [isDownloadingReport, setIsDownloadingReport] = useState(false);

  const activeToken = guard.status === 'ready' ? guard.adminSession.token : null;

  const visibleReviewRecords = useMemo(() => {
    const activeRows = records.filter((row) => !row.removed);
    if (reviewFilter === 'valid') {
      return activeRows.filter((row) => row.validationStatus === 'valid');
    }
    if (reviewFilter === 'issues') {
      return activeRows.filter((row) => row.validationStatus !== 'valid');
    }
    return activeRows;
  }, [records, reviewFilter]);

  const validSelectedCount = useMemo(
    () =>
      records.filter(
        (row) => !row.removed && row.validationStatus === 'valid' && row.selected
      ).length,
    [records]
  );

  if (guard.status === 'loading') {
    return <AdminLoadingView />;
  }

  if (guard.status === 'redirect') {
    return <Redirect href={guard.redirectHref} />;
  }

  const handleResetToUpload = async () => {
    const oldReportId = importResult?.reportId;
    if (oldReportId && activeToken) {
      await authService.clearBulkImportReport(activeToken, oldReportId).catch(() => {});
    }
    setStep('upload');
    setErrorMessage('');
    setInfoMessage('');
    setFileMeta(null);
    setRecords([]);
    setReviewSummary({
      totalDetected: 0,
      validCount: 0,
      invalidCount: 0,
      duplicateCount: 0,
    });
    setReviewFilter('all');
    setHasPendingEdits(false);
    setIdempotencyKey('');
    setImportResult(null);
  };

  const handleSelectAndUploadFile = async () => {
    if (isExtracting) {
      return;
    }
    setErrorMessage('');
    setInfoMessage('');

    let pickerResult;
    try {
      pickerResult = await DocumentPicker.getDocumentAsync({
        type: DOCUMENT_PICKER_TYPES,
        copyToCacheDirectory: true,
        multiple: false,
      });
    } catch {
      setErrorMessage('Unable to open the document picker.');
      return;
    }

    if (pickerResult?.canceled || !pickerResult?.assets?.[0]) {
      return;
    }

    const asset = pickerResult.assets[0];
    const ext = getFileExtension(asset.name);

    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setErrorMessage(
        'Unsupported file type. Please select a CSV, DOC, DOCX, or PDF file.'
      );
      return;
    }

    if (typeof asset.size === 'number' && asset.size === 0) {
      setErrorMessage('The selected file is empty.');
      return;
    }

    if (typeof asset.size === 'number' && asset.size > MAX_UPLOAD_BYTES) {
      setErrorMessage('The selected file exceeds the 10 MB size limit.');
      return;
    }

    setIsExtracting(true);
    try {
      const extracted = await authService.extractBulkStudentImport(activeToken, asset);
      setFileMeta({
        fileName: extracted.fileName || asset.name,
        fileType: extracted.fileType || ext.slice(1).toUpperCase(),
        extractMethod: extracted.extractMethod,
        usedOcr: Boolean(extracted.usedOcr),
      });
      setRecords(Array.isArray(extracted.records) ? extracted.records : []);
      setReviewSummary(
        extracted.summary || {
          totalDetected: 0,
          validCount: 0,
          invalidCount: 0,
          duplicateCount: 0,
        }
      );
      setReviewFilter('all');
      setHasPendingEdits(false);
      setIdempotencyKey(`import-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
      setStep('review');
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(
        error?.message || 'Unable to extract student records from the selected file.'
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const runServerRevalidation = async (nextRecords = records) => {
    setIsRevalidating(true);
    setErrorMessage('');
    try {
      const result = await authService.validateBulkStudentImport(activeToken, {
        records: nextRecords,
      });
      const updatedRecords = Array.isArray(result?.records) ? result.records : nextRecords;
      setRecords(updatedRecords);
      if (result?.summary) {
        setReviewSummary(result.summary);
      }
      setHasPendingEdits(false);
      return {
        records: updatedRecords,
        summary: result?.summary || reviewSummary,
      };
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return null;
      }
      setErrorMessage(error?.message || 'Unable to revalidate records.');
      return null;
    } finally {
      setIsRevalidating(false);
    }
  };

  const handleNameChange = (recordId, nextName) => {
    setHasPendingEdits(true);
    setRecords((prev) =>
      prev.map((row) => (row.id === recordId ? { ...row, name: nextName } : row))
    );
  };

  const handleToggleSelectRow = (recordId) => {
    setRecords((prev) =>
      prev.map((row) =>
        row.id === recordId ? { ...row, selected: !row.selected } : row
      )
    );
  };

  const handleRemoveRow = async (recordId) => {
    const nextRecords = records.map((row) =>
      row.id === recordId ? { ...row, removed: true, selected: false } : row
    );
    setRecords(nextRecords);
    await runServerRevalidation(nextRecords);
  };

  const executeCommitImport = async (recordsToCommit) => {
    if (isCommitting) {
      return;
    }
    setIsCommitting(true);
    setErrorMessage('');
    setInfoMessage('');

    try {
      const result = await authService.commitBulkStudentImport(activeToken, {
        records: recordsToCommit,
        idempotencyKey,
      });
      setImportResult(result);
      setStep('results');
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(error?.message || 'Bulk Student import failed.');
    } finally {
      setIsCommitting(false);
    }
  };

  const handleConfirmAndImport = async () => {
    if (isCommitting || isRevalidating) {
      return;
    }

    const validated = hasPendingEdits ? await runServerRevalidation() : { records, summary: reviewSummary };
    if (!validated) {
      return;
    }

    const eligibleCount = validated.records.filter(
      (r) => !r.removed && r.validationStatus === 'valid' && r.selected
    ).length;

    if (eligibleCount === 0) {
      setErrorMessage(
        'No valid student records are selected for import. Fix invalid rows or upload another file.'
      );
      return;
    }

    const skippedOrInvalidCount =
      (validated.summary?.invalidCount || 0) +
      (validated.summary?.duplicateCount || 0) +
      validated.records.filter(
        (r) => !r.removed && r.validationStatus === 'valid' && !r.selected
      ).length;

    const detailLine =
      skippedOrInvalidCount > 0
        ? `${eligibleCount} valid Student account(s) will be created with auto-generated Student IDs, emails, and initial passwords. ${skippedOrInvalidCount} invalid, duplicate, or unselected row(s) will be skipped and logged in the report.`
        : `${eligibleCount} Student account(s) will be created with auto-generated Student IDs, institutional emails, and hashed initial passwords.`;

    Alert.alert('Confirm Bulk Student Import', detailLine, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: `Import ${eligibleCount} Student${eligibleCount === 1 ? '' : 's'}`,
        onPress: () => executeCommitImport(validated.records),
      },
    ]);
  };

  const handleDownloadReport = async () => {
    if (!importResult?.reportId || isDownloadingReport) {
      return;
    }

    setIsDownloadingReport(true);
    setErrorMessage('');
    setInfoMessage('');

    try {
      const { text: csvText, fileName } = await authService.downloadBulkImportReport(
        activeToken,
        importResult.reportId
      );

      const reportFile = new File(Paths.cache, fileName);
      reportFile.create({ overwrite: true });
      await reportFile.write(csvText);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(reportFile.uri, {
          mimeType: 'text/csv',
          dialogTitle: 'Save or Share Student Import Report',
          UTI: 'public.comma-separated-values-text',
        });
        setInfoMessage(`Report exported: ${fileName}`);
      } else {
        setInfoMessage(`Report saved locally to cache: ${fileName}`);
      }
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        await clearAdminSession();
        return;
      }
      setErrorMessage(error?.message || 'Unable to download import report.');
    } finally {
      setIsDownloadingReport(false);
    }
  };

  const renderReviewRecord = ({ item }) => {
    const badge = getValidationBadgeStyle(item.validationStatus);
    const isValid = item.validationStatus === 'valid';

    return (
      <View style={styles.recordCard}>
        <View style={styles.recordHeaderRow}>
          <Text style={styles.rowNumberText}>Row #{item.rowNumber}</Text>

          <View style={styles.recordHeaderActions}>
            <View style={[styles.validationBadge, badge.container]}>
              <Text style={[styles.validationBadgeText, badge.text]}>
                {badge.label}
              </Text>
            </View>

            <Pressable
              onPress={() => handleRemoveRow(item.id)}
              disabled={isCommitting}
              accessibilityRole="button"
              accessibilityLabel={`Remove row ${item.rowNumber}`}
              style={({ pressed }) => [
                styles.removeRowButton,
                pressed && styles.removeRowButtonPressed,
              ]}
            >
              <Text style={styles.removeRowText}>Remove</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.inputLabel}>Student Full Name</Text>
        <View style={styles.recordInputRow}>
          <TextInput
            style={styles.recordNameInput}
            value={item.name}
            onChangeText={(text) => handleNameChange(item.id, text)}
            placeholder="Enter student full name"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="words"
            editable={!isCommitting}
          />
          {isValid ? (
            <Pressable
              onPress={() => handleToggleSelectRow(item.id)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: item.selected }}
              style={[
                styles.includeToggle,
                item.selected && styles.includeToggleSelected,
              ]}
            >
              <Text
                style={[
                  styles.includeToggleText,
                  item.selected && styles.includeToggleTextSelected,
                ]}
              >
                {item.selected ? 'Include' : 'Skip'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {item.errorMessage ? (
          <Text style={styles.rowErrorText}>{item.errorMessage}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.ambientTopRight} pointerEvents="none" />
      <View style={styles.ambientBottomLeft} pointerEvents="none" />

      {step === 'review' ? (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <FlatList
            data={visibleReviewRecords}
            keyExtractor={(item) => item.id}
            renderItem={renderReviewRecord}
            ItemSeparatorComponent={() => <View style={styles.listSeparator} />}
            ListHeaderComponent={
              <View>
                <AdminSubpageHeader
                  backLabel="Overview"
                  onBack={() => router.replace('/admin-portal/dashboard')}
                  activeSectionKey="import-students"
                  onSelectSection={(item, isActive) => {
                    if (!isActive) {
                      router.replace(item.route);
                    }
                  }}
                />

                <View style={styles.titleBlock}>
                  <View style={styles.sectionBadge}>
                    <Text style={styles.sectionBadgeText}>Step 2 of 3 • Review & Correct</Text>
                  </View>
                  <Text style={[styles.heading, isCompact && styles.headingCompact]}>
                    Review Extracted Records
                  </Text>
                  <Text style={styles.subtext}>
                    Edit names, remove duplicates, and revalidate before creating accounts.
                  </Text>
                </View>

                {fileMeta ? (
                  <View style={styles.fileMetaCard}>
                    <View style={styles.fileMetaTextGroup}>
                      <Text style={styles.fileMetaName} numberOfLines={1}>
                        {fileMeta.fileName}
                      </Text>
                      <Text style={styles.fileMetaDetail}>
                        Format: {fileMeta.fileType}
                        {fileMeta.usedOcr ? ' • OCR Extracted' : ''}
                      </Text>
                    </View>

                    <Pressable
                      onPress={handleResetToUpload}
                      disabled={isCommitting}
                      accessibilityRole="button"
                      accessibilityLabel="Upload another file"
                      style={({ pressed }) => [
                        styles.changeFileButton,
                        pressed && styles.changeFileButtonPressed,
                      ]}
                    >
                      <Text style={styles.changeFileText}>Change File</Text>
                    </Pressable>
                  </View>
                ) : null}

                {fileMeta?.usedOcr ? (
                  <View style={styles.ocrNoticeBanner}>
                    <Text style={styles.ocrNoticeText}>
                      Extracted via OCR from a scanned PDF. Please carefully inspect names for spelling accuracy before importing.
                    </Text>
                  </View>
                ) : null}

                {errorMessage ? (
                  <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                    <Text style={styles.errorText}>{errorMessage}</Text>
                  </View>
                ) : null}

                <View style={styles.statsGrid}>
                  <View style={styles.statCard}>
                    <Text style={styles.statValue}>{reviewSummary.totalDetected}</Text>
                    <Text style={styles.statLabel}>Detected</Text>
                  </View>
                  <View style={styles.statCard}>
                    <Text style={styles.statValue}>{reviewSummary.validCount}</Text>
                    <Text style={styles.statLabel}>Valid</Text>
                  </View>
                  <View style={styles.statCard}>
                    <Text style={[styles.statValue, styles.statErrorValue]}>
                      {reviewSummary.invalidCount}
                    </Text>
                    <Text style={styles.statLabel}>Invalid</Text>
                  </View>
                  <View style={styles.statCard}>
                    <Text style={[styles.statValue, styles.statWarnValue]}>
                      {reviewSummary.duplicateCount}
                    </Text>
                    <Text style={styles.statLabel}>Duplicate</Text>
                  </View>
                </View>

                <View style={styles.filterRow}>
                  {REVIEW_FILTERS.map((filter) => {
                    const selected = reviewFilter === filter.key;
                    return (
                      <Pressable
                        key={filter.key}
                        onPress={() => setReviewFilter(filter.key)}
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
            }
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No records in this filter</Text>
                <Text style={styles.emptySubtitle}>
                  Switch filters or upload another document to import students.
                </Text>
              </View>
            }
            ListFooterComponent={
              <View style={styles.reviewFooterActions}>
                <Pressable
                  onPress={() => runServerRevalidation()}
                  disabled={isRevalidating || isCommitting}
                  accessibilityRole="button"
                  accessibilityLabel="Revalidate Records"
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    pressed && styles.secondaryButtonPressed,
                  ]}
                >
                  {isRevalidating ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.primary} />
                      <Text style={styles.secondaryButtonText}>Revalidating...</Text>
                    </View>
                  ) : (
                    <Text style={styles.secondaryButtonText}>
                      {hasPendingEdits ? 'Revalidate Edited Records' : 'Revalidate All'}
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  onPress={handleConfirmAndImport}
                  disabled={isCommitting || isRevalidating}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm Bulk Import"
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && styles.primaryButtonPressed,
                    (isCommitting || isRevalidating) && styles.buttonDisabled,
                  ]}
                >
                  {isCommitting ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                      <Text style={styles.primaryButtonText}>Creating Student Accounts...</Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      {hasPendingEdits
                        ? 'Validate & Import Students'
                        : `Import ${validSelectedCount} Valid Student${validSelectedCount === 1 ? '' : 's'}`}
                    </Text>
                  )}
                </Pressable>

                <Pressable
                  onPress={handleResetToUpload}
                  disabled={isCommitting}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel Import"
                  style={({ pressed }) => [
                    styles.cancelButton,
                    pressed && styles.secondaryButtonPressed,
                  ]}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </Pressable>
              </View>
            }
            contentContainerStyle={[
              styles.scrollContent,
              { paddingHorizontal: horizontalPadding },
              isCompact && styles.scrollContentCompact,
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          />
        </KeyboardAvoidingView>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingHorizontal: horizontalPadding },
            isCompact && styles.scrollContentCompact,
          ]}
          showsVerticalScrollIndicator={false}
        >
          <AdminSubpageHeader
            backLabel="Overview"
            onBack={() => router.replace('/admin-portal/dashboard')}
            activeSectionKey="import-students"
            onSelectSection={(item, isActive) => {
              if (!isActive) {
                router.replace(item.route);
              }
            }}
          />

          {step === 'upload' ? (
            <>
              <View style={styles.titleBlock}>
                <View style={styles.sectionBadge}>
                  <Text style={styles.sectionBadgeText}>Admin Module • Bulk Import</Text>
                </View>
                <Text style={[styles.heading, isCompact && styles.headingCompact]}>
                  Bulk Student Import
                </Text>
                <Text style={styles.subtext}>
                  Upload a CSV, Word (.doc, .docx), or PDF roster to extract, review, and create student accounts automatically.
                </Text>
              </View>

              {errorMessage ? (
                <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              ) : null}

              <View style={styles.uploadCard}>
                <View style={styles.uploadIconCircle}>
                  <SymbolView
                    name="doc.badge.plus"
                    size={26}
                    tintColor={COLORS.primary}
                    fallback={<Text style={styles.uploadIconFallback}>↑</Text>}
                  />
                </View>

                <Text style={styles.uploadCardTitle}>Select Student Roster File</Text>
                <Text style={styles.uploadCardBody}>
                  Supported formats: CSV, DOC, DOCX, and PDF (including tables or scanned PDFs via OCR). Max 10 MB.
                </Text>

                <View style={styles.formatPillRow}>
                  {['CSV', 'DOC', 'DOCX', 'PDF'].map((fmt) => (
                    <View key={fmt} style={styles.formatPill}>
                      <Text style={styles.formatPillText}>{fmt}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.infoNoteBox}>
                  <Text style={styles.infoNoteTitle}>Automatic Credential Allocation</Text>
                  <Text style={styles.infoNoteText}>
                    Full Name is extracted locally for each student. Student IDs (stuYYaNNNN), institutional emails (@averra.edu), and hashed initial passwords are generated automatically on this device.
                  </Text>
                </View>

                <Pressable
                  onPress={handleSelectAndUploadFile}
                  disabled={isExtracting}
                  accessibilityRole="button"
                  accessibilityLabel="Choose File to Import"
                  style={({ pressed }) => [
                    styles.primaryButton,
                    pressed && !isExtracting && styles.primaryButtonPressed,
                    isExtracting && styles.buttonDisabled,
                  ]}
                >
                  {isExtracting ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                      <Text style={styles.primaryButtonText}>
                        Processing & Extracting...
                      </Text>
                    </View>
                  ) : (
                    <Text style={styles.primaryButtonText}>Choose File & Extract</Text>
                  )}
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.titleBlock}>
                <View style={styles.sectionBadge}>
                  <Text style={styles.sectionBadgeText}>Step 3 of 3 • Import Complete</Text>
                </View>
                <Text style={[styles.heading, isCompact && styles.headingCompact]}>
                  Import Results
                </Text>
                <Text style={styles.subtext}>
                  Download the CSV report below before leaving so you can distribute generated credentials to students.
                </Text>
              </View>

              {errorMessage ? (
                <View style={styles.errorBanner} accessibilityLiveRegion="polite">
                  <Text style={styles.errorText}>{errorMessage}</Text>
                </View>
              ) : null}

              {infoMessage ? (
                <View style={styles.successBanner} accessibilityLiveRegion="polite">
                  <Text style={styles.successText}>{infoMessage}</Text>
                </View>
              ) : null}

              <View style={styles.statsGrid}>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>
                    {importResult?.summary?.totalDetected ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Detected</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>
                    {importResult?.summary?.importedCount ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Imported</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={[styles.statValue, styles.statErrorValue]}>
                    {importResult?.summary?.failedCount ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Failed</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={[styles.statValue, styles.statWarnValue]}>
                    {importResult?.summary?.skippedCount ?? 0}
                  </Text>
                  <Text style={styles.statLabel}>Skipped</Text>
                </View>
              </View>

              <Pressable
                onPress={handleDownloadReport}
                disabled={isDownloadingReport || !importResult?.reportId}
                accessibilityRole="button"
                accessibilityLabel="Download Import Report CSV"
                style={({ pressed }) => [
                  styles.primaryButton,
                  { marginBottom: SPACING.md },
                  pressed && !isDownloadingReport && styles.primaryButtonPressed,
                  isDownloadingReport && styles.buttonDisabled,
                ]}
              >
                {isDownloadingReport ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                    <Text style={styles.primaryButtonText}>Preparing CSV Report...</Text>
                  </View>
                ) : (
                  <Text style={styles.primaryButtonText}>Download CSV Report</Text>
                )}
              </Pressable>

              <View style={styles.sectionBlock}>
                <Text style={styles.sectionHeading}>
                  Successful Accounts ({importResult?.successful?.length || 0})
                </Text>
                {importResult?.successful?.length > 0 ? (
                  <View style={styles.listStack}>
                    {importResult.successful.map((entry) => (
                      <View
                        key={entry.id || entry.studentId}
                        style={styles.resultSuccessCard}
                      >
                        <Text style={styles.resultName}>{entry.name}</Text>
                        <View style={styles.credentialRow}>
                          <Text style={styles.credentialLabel}>Student ID</Text>
                          <Text style={styles.credentialValue}>{entry.studentId}</Text>
                        </View>
                        <View style={styles.credentialRow}>
                          <Text style={styles.credentialLabel}>Email</Text>
                          <Text style={styles.credentialValue} numberOfLines={1}>
                            {entry.email}
                          </Text>
                        </View>
                        <View style={styles.credentialRow}>
                          <Text style={styles.credentialLabel}>Initial Password</Text>
                          <Text style={styles.credentialSecret} selectable>
                            {entry.initialPassword}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptySubtitle}>No student accounts were created.</Text>
                  </View>
                )}
              </View>

              {(importResult?.failed?.length || 0) + (importResult?.skipped?.length || 0) > 0 ? (
                <View style={styles.sectionBlock}>
                  <Text style={styles.sectionHeading}>
                    Failed & Skipped Records (
                    {(importResult?.failed?.length || 0) +
                      (importResult?.skipped?.length || 0)}
                    )
                  </Text>
                  <View style={styles.listStack}>
                    {(importResult?.failed || []).map((entry, idx) => (
                      <View key={`fail-${entry.rowNumber}-${idx}`} style={styles.resultFailedCard}>
                        <Text style={styles.resultName}>
                          Row #{entry.rowNumber}: {entry.name || 'Unnamed Record'}
                        </Text>
                        <Text style={styles.rowErrorText}>Failed: {entry.reason}</Text>
                      </View>
                    ))}
                    {(importResult?.skipped || []).map((entry, idx) => (
                      <View key={`skip-${entry.rowNumber}-${idx}`} style={styles.resultSkippedCard}>
                        <Text style={styles.resultName}>
                          Row #{entry.rowNumber}: {entry.name || 'Unnamed Record'}
                        </Text>
                        <Text style={styles.skipReasonText}>Skipped: {entry.reason}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              <Pressable
                onPress={handleResetToUpload}
                accessibilityRole="button"
                accessibilityLabel="Done and Import Another File"
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Done • Import Another File</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      )}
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
  errorBanner: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    color: '#B91C1C',
  },
  successBanner: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  successText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.primary,
  },
  ocrNoticeBanner: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  ocrNoticeText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    color: '#92400E',
  },
  uploadCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.xl,
    padding: SPACING.lg,
    shadowColor: COLORS.shadow,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
  },
  uploadIconCircle: {
    width: 54,
    height: 54,
    borderRadius: RADII.lg,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  uploadIconFallback: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.primary,
  },
  uploadCardTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: SPACING.xs + 2,
  },
  uploadCardBody: {
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.textSecondary,
    marginBottom: SPACING.md,
  },
  formatPillRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  formatPill: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  formatPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  infoNoteBox: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    padding: SPACING.md - 2,
    marginBottom: SPACING.md + 2,
  },
  infoNoteTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: 2,
  },
  infoNoteText: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
  fileMetaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  fileMetaTextGroup: {
    flex: 1,
  },
  fileMetaName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  fileMetaDetail: {
    marginTop: 2,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.primary,
  },
  changeFileButton: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.pill,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  changeFileButtonPressed: {
    backgroundColor: COLORS.accentSoft,
  },
  changeFileText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  statCard: {
    width: '23.2%',
    minWidth: 74,
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingVertical: SPACING.sm + 4,
    paddingHorizontal: SPACING.xs,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.primary,
  },
  statErrorValue: {
    color: '#B91C1C',
  },
  statWarnValue: {
    color: '#B45309',
  },
  statLabel: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  filterChip: {
    flex: 1,
    height: 36,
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
  listSeparator: {
    height: SPACING.sm + 2,
  },
  recordCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  recordHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  rowNumberText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  recordHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  validationBadge: {
    borderRadius: RADII.pill,
    paddingVertical: 3,
    paddingHorizontal: 10,
  },
  badgeValid: {
    backgroundColor: COLORS.surfaceMuted,
  },
  badgeValidText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary,
  },
  badgeInvalid: {
    backgroundColor: '#FEE2E2',
  },
  badgeInvalidText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B91C1C',
  },
  badgeDuplicate: {
    backgroundColor: '#FEF3C7',
  },
  badgeDuplicateText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  validationBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  removeRowButton: {
    paddingVertical: 3,
    paddingHorizontal: 8,
  },
  removeRowButtonPressed: {
    opacity: 0.6,
  },
  removeRowText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  recordInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  recordNameInput: {
    flex: 1,
    height: 44,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    paddingHorizontal: SPACING.sm + 4,
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  includeToggle: {
    height: 44,
    paddingHorizontal: 12,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  includeToggleSelected: {
    backgroundColor: COLORS.surfaceMuted,
    borderColor: COLORS.primary,
  },
  includeToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  includeToggleTextSelected: {
    color: COLORS.primary,
  },
  rowErrorText: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '600',
    color: '#B91C1C',
  },
  skipReasonText: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '600',
    color: '#92400E',
  },
  reviewFooterActions: {
    marginTop: SPACING.lg,
    gap: SPACING.sm + 2,
  },
  primaryButton: {
    width: '100%',
    height: 54,
    backgroundColor: COLORS.primary,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLORS.primary,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 3,
  },
  primaryButtonPressed: {
    backgroundColor: COLORS.primaryPressed,
    transform: [{ scale: 0.985 }],
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textOnPrimary,
  },
  secondaryButton: {
    width: '100%',
    height: 50,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accent,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonPressed: {
    backgroundColor: COLORS.surfaceMuted,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.primary,
  },
  cancelButton: {
    width: '100%',
    height: 46,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  buttonDisabled: {
    opacity: 0.72,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  sectionBlock: {
    marginBottom: SPACING.lg,
  },
  sectionHeading: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm + 2,
  },
  listStack: {
    gap: SPACING.sm + 2,
  },
  resultSuccessCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.accentSoft,
    borderRadius: RADII.lg,
    padding: SPACING.md,
    gap: 6,
  },
  resultFailedCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  resultSkippedCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: RADII.lg,
    padding: SPACING.md,
  },
  resultName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  credentialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  credentialLabel: {
    fontSize: 13,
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
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    padding: SPACING.lg,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textSecondary,
  },
});
