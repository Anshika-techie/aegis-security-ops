import {
  BarChart3, Ban, BookOpenCheck, Crosshair, FileText, Globe2, LayoutDashboard,
  Settings, Siren, Users,
} from 'lucide-react';
import RoleSidebar from './RoleSidebar';

const navigation = [
  { label: 'Administration', items: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    { to: '/admin/users', label: 'User management', icon: Users },
    { to: '/admin/rules', label: 'Detection rules', icon: BookOpenCheck },
  ] },
  { label: 'Security operations', items: [
    { to: '/admin/events', label: 'Security events', icon: Siren },
    { to: '/admin/attacks', label: 'Detected attacks', icon: Crosshair },
    { to: '/admin/blocked', label: 'Blocked requests', icon: Ban },
    { to: '/admin/intelligence', label: 'Threat intelligence', icon: Globe2 },
    { to: '/admin/analytics', label: 'Attack analytics', icon: BarChart3 },
    { to: '/admin/reports', label: 'Reports', icon: FileText },
  ] },
  { label: 'System', items: [
    { to: '/admin/audit-logs', label: 'Audit logs', icon: FileText },
    { to: '/admin/settings', label: 'System settings', icon: Settings },
  ] },
];

export default function AdminSidebar() {
  return <RoleSidebar role="admin" navigation={navigation} />;
}
