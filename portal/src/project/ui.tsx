import { useId, cloneElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  Search,
  TriangleAlert,
  LoaderCircle,
  Inbox,
} from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { createRouteSurfaceNavigationState } from '@nocobase/portal-sdk/routing';
import { CanAccess } from '@/components/access-control/can-access';
import { Button } from '@/components/ui/button';
import {
  priorities,
  projectPriorities,
  normalizeProjectPriority,
  projectStates,
  taskDisplayStates,
  effectiveTaskState,
  effectiveProjectState,
  milestoneStates,
  type Person,
  nameOf,
  progress,
  messageOf,
} from './domain';
import { SearchSelect } from './SearchSelect';
export { Button, CanAccess };
export function Status({
  value,
  dueDate,
  plannedEnd,
  type = 'task',
}: {
  value: string;
  dueDate?: string;
  plannedEnd?: string;
  type?: 'project' | 'task' | 'milestone';
}) {
  const display =
    type === 'task'
      ? value === 'overdue'
        ? 'overdue'
        : effectiveTaskState({ task_status: value, due_date: dueDate })
      : type === 'project'
        ? effectiveProjectState({ project_status: value, planned_end_date: plannedEnd })
        : value;
  const labels = type === 'project' ? projectStates : type === 'milestone' ? milestoneStates : taskDisplayStates;
  const Icon =
    display === 'completed'
      ? CircleCheck
      : display === 'in_progress'
      ? CircleDot
      : display === 'overdue'
      ? TriangleAlert
      : display === 'todo' || display === 'planned'
      ? CircleDashed
      : Circle;
  return (
    <span className={'status status-' + display}>
      <Icon size={13} />
      {labels[display as keyof typeof labels] || display || '待开始'}
    </span>
  );
}
export function Priority({ value, kind = 'task' }: { value: string; kind?: 'task' | 'project' }) {
  if (kind === 'project') {
    const key = normalizeProjectPriority(value);
    return (
      <span className={'priority priority-' + key}>
        <i />
        <span>{projectPriorities[key]}</span>
      </span>
    );
  }
  return (
    <span className={'priority priority-' + value}>
      <i />
      <span>{priorities[value as keyof typeof priorities] || '未分类'}</span>
    </span>
  );
}
export function Avatar({ person }: { person?: Person }) {
  return (
    <span className={'person ' + (!person ? 'unassigned' : '')} title={nameOf(person)}>
      <span className="avatar">{person ? nameOf(person).slice(-2) : '—'}</span>
      <span>{nameOf(person)}</span>
    </span>
  );
}
export function Progress({ value }: { value: number }) {
  const n = progress(value);
  return (
    <span className="progress-wrap">
      <span className="progress-track">
        <i style={{ width: n + '%' }} />
      </span>
      <small>{n}%</small>
    </span>
  );
}
export function PageTitle({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      <div className="title-actions">{children}</div>
    </div>
  );
}
export function SearchBox({
  value,
  onChange,
  placeholder = '搜索名称或编号',
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="searchbox">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" aria-label="清空搜索" onClick={() => onChange('')}>
          ×
        </button>
      )}
    </label>
  );
}
export function State({
  loading,
  error,
  empty,
  retry,
  children,
}: {
  loading?: boolean;
  error?: unknown;
  empty?: boolean;
  retry?: () => void;
  children?: ReactNode;
}) {
  if (loading)
    return (
      <div className="page-state" role="status">
        <LoaderCircle className="animate-spin" size={23} />
        正在加载
      </div>
    );
  if (error)
    return (
      <div className="page-state error" role="alert">
        <TriangleAlert />
        <strong>加载未完成</strong>
        <span>{messageOf(error)}</span>
        <Button variant="outline" onClick={retry}>
          重试
        </Button>
      </div>
    );
  if (empty)
    return (
      <div className="page-state">
        <Inbox size={28} />
        <strong>当前范围暂无记录</strong>
        <span>调整筛选，或新建一条记录开始协作。</span>
      </div>
    );
  return <>{children}</>;
}
export function useOpen() {
  const navigate = useNavigate(),
    location = useLocation();
  return (target: string) => {
    const hashAt = target.indexOf('#');
    const routePart = hashAt < 0 ? target : target.slice(0, hashAt);
    const queryAt = routePart.indexOf('?');
    const pathname = queryAt < 0 ? routePart : routePart.slice(0, queryAt);
    const search = new URLSearchParams(location.search);
    if (queryAt >= 0)
      new URLSearchParams(routePart.slice(queryAt + 1)).forEach((value, key) => search.set(key, value));
    navigate(
      {
        pathname,
        search: search.size ? '?' + search.toString() : '',
        hash: hashAt < 0 ? location.hash : target.slice(hashAt),
      },
      { state: createRouteSurfaceNavigationState(location) }
    );
  };
}
export function FilterSelect({
  value,
  onChange,
  options,
  label,
}: {
  value: string;
  onChange: (s: string) => void;
  options: Record<string, string>;
  label: string;
}) {
  return (
    <SearchSelect
      aria-label={label}
      className="filter-select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{label}</option>
      {Object.entries(options).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </SearchSelect>
  );
}
export function Pager({
  page,
  total,
  size = 30,
  onChange,
}: {
  page: number;
  total: number;
  size?: number;
  onChange: (page: number) => void;
}) {
  return (
    <footer className="pager">
      <span>共 {total} 条</span>
      <div>
        <Button
          size="sm"
          variant="ghost"
          aria-label="上一页"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ArrowLeft size={15} />
        </Button>
        <span>
          {page} / {Math.max(1, Math.ceil(total / size))}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-label="下一页"
          disabled={page * size >= total}
          onClick={() => onChange(page + 1)}
        >
          <ArrowRight size={15} />
        </Button>
      </div>
    </footer>
  );
}
export function Field({
  label,
  children,
  wide = false,
  required = false,
}: {
  label: string;
  wide?: boolean;
  required?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const input = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, { id })
    : children;
  return (
    <div className={'form-field ' + (wide ? 'wide' : '')}>
      <label htmlFor={id}>
        {label}
        {required && <em> *</em>}
      </label>
      {input}
    </div>
  );
}

export function FormSection({
  title,
  children,
  columns = 2,
}: {
  title: string;
  children: ReactNode;
  columns?: 1 | 2 | 3 | 4;
}) {
  return (
    <section className="form-section">
      <h3 className="form-section-title">{title}</h3>
      <div className="form-grid" data-columns={columns}>
        {children}
      </div>
    </section>
  );
}

export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>{title}</h2>
        {action}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}
export function Breadcrumb({ title }: { title: string }) {
  return (
    <div className="project-breadcrumb">
      <Link to="/projects">项目</Link>
      <span>/</span>
      <strong>{title}</strong>
    </div>
  );
}
