// Role dashboard router: one scoped RPC per role (single round trip), rendered by a role-specific module.
import { guardPage } from '../guards/routeGuard.js';
import { mountShell } from '../components/shell.js';
import { areaOf, roleForArea } from '../guards/access.js';
import { ROLE_LABEL } from '../config/constants.js';
import { loadDashboard } from '../services/dashboardService.js';
import { signedAvatarUrl } from '../services/profileService.js';
import { renderAdminDashboard } from '../dashboards/admin.js';
import { renderDepartmentDashboard } from '../dashboards/department.js';
import { renderLecturerDashboard } from '../dashboards/lecturer.js';
import { renderStudentDashboard } from '../dashboards/student.js';
import { loadingSkeleton, errorPanel } from '../dashboards/shared.js';
import { refreshIcons } from '../utils/dom.js';
import { logError } from '../utils/errors.js';

(async function init() {
  const ctx = await guardPage(); if (!ctx) return;
  const role = roleForArea(ctx, areaOf(window.location.pathname));
  const main = mountShell({ ctx, role, title: 'Dashboard', crumbs: [ROLE_LABEL[role], 'Dashboard'], activeId: 'dashboard' });
  async function load() {
    main.replaceChildren(loadingSkeleton());
    try {
      const { data, announcements, announcementsFailed } = await loadDashboard(role);
      const args = { ctx, role, data, announcements, announcementsFailed };
      const nodes = role === 'system_admin' ? renderAdminDashboard(args) : role === 'student' ? renderStudentDashboard({ ...args, avatarUrl: await signedAvatarUrl(ctx.avatar_path).catch(() => null) })
        : role === 'lecturer' ? renderLecturerDashboard(args) : renderDepartmentDashboard(args);
      main.replaceChildren(...nodes.filter(Boolean)); refreshIcons();
    } catch (e) { logError('dashboard', e); main.replaceChildren(errorPanel(load)); refreshIcons(); }
  }
  load(); main.focus();
})().catch((e) => { logError('dashboard.init', e); });
