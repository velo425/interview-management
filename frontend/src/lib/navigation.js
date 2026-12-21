import { DASHBOARD_HOME, ROLES } from './roles';

export { DASHBOARD_HOME };

export const NAV_ITEMS = [
  {
    id: 'schedule',
    label: 'Schedule',
    path: '/dashboard/schedule',
    roles: [ROLES.ADMIN, ROLES.CALLER, ROLES.TEAM_MEMBER],
  },
  {
    id: 'analysis',
    label: 'Analysis',
    path: '/dashboard/report',
    roles: [ROLES.ADMIN],
  },
  {
    id: 'report',
    label: 'Report',
    path: '/dashboard/requests',
    roles: [ROLES.ADMIN, ROLES.CALLER],
  },
  {
    id: 'payroll',
    label: 'Payroll',
    path: '/dashboard/payroll',
    roles: [ROLES.ADMIN, ROLES.CALLER],
  },
  {
    id: 'team',
    label: 'Profile',
    path: '/dashboard/team',
    roles: [ROLES.ADMIN, ROLES.CALLER, ROLES.TEAM_MEMBER],
  },
  {
    id: 'jobs',
    label: 'Jobs',
    path: '/dashboard/jobs',
    roles: [ROLES.ADMIN, ROLES.CALLER, ROLES.TEAM_MEMBER],
  },
  {
    id: 'users',
    label: 'Users',
    path: '/dashboard/users',
    roles: [ROLES.ADMIN],
  },
  {
    id: 'callers',
    label: 'Callers',
    path: '/dashboard/callers',
    roles: [ROLES.ADMIN, ROLES.CALLER, ROLES.TEAM_MEMBER],
  },
  {
    id: 'settings',
    label: 'Settings',
    path: '/dashboard/settings',
    roles: [ROLES.ADMIN, ROLES.TEAM_MEMBER],
  },
];

export function getNavItemsForRole(role) {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function openDashboardPath(path) {
  const url = new URL(path, window.location.origin);
  window.open(url.href, '_blank', 'noopener,noreferrer');
}
