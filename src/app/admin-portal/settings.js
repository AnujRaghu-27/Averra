import AdminSectionPlaceholder from '../../components/AdminSectionPlaceholder';

export default function AdminSettingsPlaceholderScreen() {
  return (
    <AdminSectionPlaceholder
      sectionKey="settings"
      title="Admin Settings"
      description="Configure institution authentication defaults, enrollment series, and Admin controls."
      plannedCapabilities={[
        'Review active institution domain and ID series rules',
        'Manage session and security preferences',
        'Configure administrative system defaults',
      ]}
    />
  );
}
