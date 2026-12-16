import { mountAdminPage, pageHead, failPage } from '../admin/adminPage.js';
import { createDataTable } from '../components/dataTable.js';
import { listNotifications, markRead } from '../services/announcementService.js';
import { markAllRead } from '../components/notifications.js';
import { toast } from '../components/toast.js';
import { el, formatDate } from '../utils/dom.js';
import { friendlyError, logError } from '../utils/errors.js';

const CATEGORIES = ['registration', 'results', 'announcement', 'academic_session', 'system'];
(async function init() {
  const page = await mountAdminPage({ title: 'Notifications', activeId: 'notifications' }); if (!page) return;
  const table = createDataTable({
    caption: 'Notifications', searchable: false, pageSize: 15, emptyText: 'You have no notifications.', fetchPage: listNotifications,
    filters: [{ name: 'state', label: 'Show', options: [{ value: 'unread', label: 'Unread' }, { value: 'read', label: 'Read' }] },
      { name: 'category', label: 'Category', options: CATEGORIES.map((c) => ({ value: c, label: c.replace('_', ' ') })) }],
    columns: [{ label: 'Notification', render: (r) => el('div', {}, el('strong', { text: r.title }), r.body ? el('div', { class: 'muted', text: r.body }) : null) },
      { label: 'Category', render: (r) => el('span', { class: 'badge badge-muted', text: r.category.replace('_', ' ') }) },
      { label: 'Received', render: (r) => formatDate(r.created_at, { dateStyle: 'medium', timeStyle: 'short' }) },
      { label: 'Status', render: (r) => (r.read_at ? el('span', { class: 'muted', text: 'Read' }) : el('span', { class: 'badge', text: 'Unread' })) },
      { label: 'Actions', render: (r) => (r.read_at ? null : el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Mark read', 'aria-label': `Mark "${r.title}" as read`,
          on: { click: async () => { try { await markRead(r.id); table.reload(); } catch (e) { logError('notif.markRead', e); toast(friendlyError(e), 'error'); } } } })) }],
  });
  const all = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Mark all as read', on: { click: async () => { try { await markAllRead(); toast('All notifications marked as read.', 'success'); table.reload(); } catch (e) { logError('notif.markAll', e); toast(friendlyError(e), 'error'); } } } });
  page.main.append(pageHead('Notifications', 'Your notification history.', all), el('div', { class: 'card' }, table.element)); table.load();
})().catch(failPage('notifications'));
