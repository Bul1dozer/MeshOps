import {
  Gauge,
  LayoutDashboard,
  Network,
  Radar,
  ScrollText,
  Settings,
  ShieldCheck,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  title: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { path: '/', label: 'Overview', title: 'Overview', icon: LayoutDashboard },
  { path: '/discovery', label: 'Discovery', title: 'Discovery and device inventory', icon: Radar },
  { path: '/speed-lab', label: 'Speed Lab', title: 'Speed Lab', icon: Gauge },
  { path: '/diagnostics', label: 'Diagnostics', title: 'Diagnostics', icon: Stethoscope },
  { path: '/security', label: 'Security', title: 'Security findings', icon: ShieldCheck },
  { path: '/topology', label: 'Topology', title: 'Network topology', icon: Network },
  { path: '/reports', label: 'Reports', title: 'Reports and history', icon: ScrollText },
  { path: '/settings', label: 'Settings', title: 'Settings and permissions', icon: Settings },
];
