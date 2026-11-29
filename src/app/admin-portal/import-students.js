import AdminSectionPlaceholder from '../../components/AdminSectionPlaceholder';

export default function AdminBulkImportPlaceholderScreen() {
  return (
    <AdminSectionPlaceholder
      sectionKey="import-students"
      title="Bulk Student Import"
      description="Import student cohorts from validated CSV spreadsheets into Averra."
      plannedCapabilities={[
        'Upload and validate student CSV files',
        'Generate sequential IDs and initial credentials per row',
        'Review import summary and export generated credentials',
      ]}
    />
  );
}
