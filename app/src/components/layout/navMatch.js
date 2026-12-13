// The nav item to highlight is the most specific one: the longest href that equals the
// current path or is a parent of it. So /admin/audits/create highlights "Create Audit"
// only, not "All Audits" as well.
export function activeHref(pathname, hrefs) {
  return hrefs
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0] || null;
}

const ID = '[^/]+';
const titleRules = (rules) => rules.map(([pattern, title]) => [new RegExp(`^${pattern}$`), title]);

const ADMIN_TITLES = titleRules([
  ['/admin/dashboard', 'Dashboard'],
  ['/admin/audits', 'Audits'],
  ['/admin/audits/create', 'Create Audit'],
  ['/admin/audits/batches', 'Audit batches'],
  [`/admin/audits/${ID}`, 'Audit details'],
  ['/admin/assignments', 'Assignments'],
  ['/admin/assignments/create', 'Assign team'],
  ['/admin/reassignments', 'Reassignments'],
  ['/admin/hospitals', 'Hospitals'],
  ['/admin/hospitals/import', 'Import Hospitals'],
  [`/admin/hospitals/${ID}`, 'Hospital details'],
  ['/admin/teams', 'Teams'],
  [`/admin/teams/${ID}`, 'Team details'],
  ['/admin/reports', 'Reports'],
  ['/admin/notifications', 'Notifications'],
  ['/admin/users', 'Users'],
  ['/admin/settings', 'Settings'],
  ['/admin/audit-logs', 'Audit Logs'],
  ['/admin/checklists', 'Checklists'],
  ['/admin/imports', 'Imports'],
]);

const TEAM_TITLES = titleRules([
  ['/team/dashboard', 'Dashboard'],
  ['/team/assignments', 'My Assignments'],
  [`/team/assignments/${ID}`, 'Assignment details'],
  ['/team/audits', 'My Audits'],
  [`/team/audits/${ID}`, 'Audit'],
  ['/team/members', 'Team Members'],
  ['/team/notifications', 'Notifications'],
  ['/team/profile', 'Profile'],
]);

// First matching rule wins, so fixed paths (e.g. /admin/audits/create) are listed before /:id.
const findTitle = (rules, pathname) => (rules.find(([re]) => re.test(pathname)) || [])[1];
export const adminTitle = (pathname) => findTitle(ADMIN_TITLES, pathname) || 'AO BSSS';
export const teamTitle = (pathname) => findTitle(TEAM_TITLES, pathname) || 'AO BSSS';
