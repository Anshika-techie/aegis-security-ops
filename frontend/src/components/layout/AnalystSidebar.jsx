import {
  BarChart3, Ban, Crosshair, FileText, Globe2, LayoutDashboard, Siren,
} from 'lucide-react';
import RoleSidebar from './RoleSidebar';

const navigation = [
  { label: 'Workspace', items: [{ to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, end: true }] },
  { label: 'Security monitoring', items: [
    { to: '/events', label: 'Security events', icon: Siren },
    { to: '/attacks', label: 'Detected attacks', icon: Crosshair },
    { to: '/blocked', label: 'Blocked requests', icon: Ban },
  ] },
  { label: 'Intelligence', items: [
    { to: '/intelligence', label: 'Threat intelligence', icon: Globe2 },
    { to: '/analytics', label: 'Attack analytics', icon: BarChart3 },
  ] },
  { label: 'Operations', items: [{ to: '/reports', label: 'Reports', icon: FileText }] },
];

export default function AnalystSidebar() {
  return <RoleSidebar role="analyst" navigation={navigation} />;
}
