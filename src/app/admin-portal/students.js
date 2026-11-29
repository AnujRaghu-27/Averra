import AdminSectionPlaceholder from '../../components/AdminSectionPlaceholder';

export default function AdminStudentsPlaceholderScreen() {
  return (
    <AdminSectionPlaceholder
      sectionKey="students"
      title="Student Management"
      description="Manage enrolled students, auto-generated Student IDs, and active status."
      plannedCapabilities={[
        'Create Student accounts with sequential ID allocation',
        'Search and filter Student directory records',
        'Update Student status or reset passwords',
      ]}
    />
  );
}
