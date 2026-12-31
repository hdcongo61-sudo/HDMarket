import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowPathIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import './adminOperationsSurface.css';

const cx = (...parts) => parts.filter(Boolean).join(' ');
export function AdminOpsShell({ title, description, actions, children, className = '', page }) {
  return <div className={cx('admin-ops', className)} data-admin-ops={page || undefined}>
    {title && <AdminOpsHeader title={title} description={description} actions={actions} />}
    {children}
  </div>;
}
export function AdminOpsHeader({ title, description, actions }) {
  return <header className="admin-ops-header">
    <div className="admin-ops-heading">
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {actions && <div className="admin-ops-actions">{actions}</div>}
  </header>;
}
export function AdminOpsButton({ children, className = '', primary = false, ...props }) {
  return <button type="button" {...props} className={cx('admin-ops-button', primary && 'admin-ops-primary', className)}>{children}</button>;
}
export function AdminOpsRefresh({ onClick, loading = false, label = 'Actualiser' }) {
  return <AdminOpsButton onClick={onClick} disabled={loading} aria-label={label} title={label}>
    <ArrowPathIcon className={cx('h-5 w-5 shrink-0', loading && 'animate-spin')} /><span className="admin-ops-refresh-label">{label}</span>
  </AdminOpsButton>;
}
export function AdminOpsMetrics({ items = [], className = '' }) {
  return <div className={cx('admin-ops-metrics', className)}>
    {items.map(({ label, value, detail, tone, onClick, active }) => {
      const contents = <><div className="admin-ops-metric-label">{label}</div>
        <div className={cx('admin-ops-metric-value', tone && `admin-ops-tone-${tone}`)}>{value ?? '—'}</div>
        {detail && <div className="admin-ops-metric-detail">{detail}</div>}</>;
      return onClick ? <button type="button" key={label} className="admin-ops-metric" aria-pressed={active === undefined ? undefined : Boolean(active)} onClick={onClick}>{contents}</button>
        : <div className="admin-ops-metric" key={label}>{contents}</div>;
    })}
  </div>;
}
export function AdminOpsPriority({ title, description, action, onClick, to, tone = 'amber' }) {
  return <section className={cx('admin-ops-priority', `admin-ops-priority-${tone}`)}>
    <div className="min-w-0"><p className="font-semibold">{title}</p>{description && <p className="admin-ops-priority-detail">{description}</p>}</div>
    {action && (to ? <Link to={to} className="admin-ops-priority-action">{action}<ChevronRightIcon className="h-4 w-4 shrink-0" /></Link>
      : <button type="button" onClick={onClick} className="admin-ops-priority-action">{action}<ChevronRightIcon className="h-4 w-4 shrink-0" /></button>)}
  </section>;
}
export function AdminOpsTabs({ items = [], value, onChange, label = 'Sections', className = '' }) {
  return <nav aria-label={label} className={cx('admin-ops-tabs', className)}>
    {items.map(({ value: key, label: text, count }) => <button type="button" key={key || 'all'} aria-pressed={value === key}
      className={cx(value === key && 'selected')} onClick={() => onChange(key)}>{text}{count != null && <span className="admin-ops-tab-count">{count}</span>}</button>)}
  </nav>;
}
export function AdminOpsPanel({ title, description, actions, className = '', children }) {
  return <section className={cx('admin-ops-panel', className)}>
    {(title || actions) && <div className="admin-ops-panel-head"><div className="min-w-0">
      {title && <h2>{title}</h2>}{description && <p>{description}</p>}
      </div>{actions && <div className="admin-ops-actions">{actions}</div>}</div>}
    {children}
  </section>;
}
export function AdminOpsEmpty({ message = 'Aucun résultat.', detail, action, onAction }) {
  return <div className="admin-ops-empty" role="status"><p className="font-semibold">{message}</p>
    {detail && <p>{detail}</p>}{action && <AdminOpsButton className="mt-3" onClick={onAction}>{action}</AdminOpsButton>}</div>;
}
