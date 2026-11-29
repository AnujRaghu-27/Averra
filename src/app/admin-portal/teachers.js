import AdminSectionPlaceholder from '../../components/AdminSectionPlaceholder';

export default function AdminTeachersPlaceholderScreen() {
  return (
    <AdminSectionPlaceholder
      sectionKey="teachers"
      title="Teacher Management"
      description="Create faculty accounts, inspect teacher directory status, and reset temporary credentials."
      plannedCapabilities={[
        'Add new Teacher accounts with institutional IDs',
        'Activate or deactivate faculty access',
        'Reset Teacher passwords securely',
      ]}
    />
  );
}
