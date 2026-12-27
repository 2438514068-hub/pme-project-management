import { Fragment, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AclPage } from '@/extensions/nocobase-acl';
import { useRecords } from './data';
import { R } from './domain';
import { FilterSelect, PageTitle, Pager, SearchBox, State } from './ui';

const RESOURCES: Record<string, string> = {
  spm_projects: '项目',
  spm_project_requests: '立项申请',
  spm_project_tasks: '任务',
  spm_project_milestones: '里程碑',
  spm_project_stages: '阶段',
  spm_deliverables: '交付物',
  spm_kpis: 'KPI',
  spm_project_kpis: '项目 KPI 关联',
  departments: '组织',
};

const ACTIONS: Record<string, string> = {
  create: '新建',
  update: '修改',
  destroy: '删除',
  close: '结项',
  close_and_archive: '结项并归档',
  unarchive: '取消归档',
  submit: '提交审批',
  approve: '审批通过',
  reject: '驳回',
  withdraw: '撤回',
};

type Snapshot = Record<string, unknown> | null | undefined;

interface ChangeLog {
  id: string | number;
  createdAt?: string;
  resource?: string | null;
  record_id?: string | null;
  action?: string | null;
  changed_fields?: string[] | null;
  before_values?: Snapshot;
  after_values?: Snapshot;
  project?: { id?: string | number; project_name?: string } | null;
  actor?: { nickname?: string; username?: string } | null;
}

function formatValue(value: unknown): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function formatTime(value?: string) {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(
    parsed.getHours()
  )}:${pad(parsed.getMinutes())}`;
}

function Diff({ log }: { log: ChangeLog }) {
  const before = log.before_values || {};
  const after = log.after_values || {};
  const fields = Array.from(
    new Set([...(log.changed_fields || []), ...Object.keys(before), ...Object.keys(after)])
  );
  return (
    <div className="log-diff">
      <table className="data-table">
        <thead>
          <tr>
            <th>字段</th>
            <th>变更前</th>
            <th>变更后</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field}>
              <td>{field}</td>
              <td>{formatValue((before as Record<string, unknown>)[field])}</td>
              <td>{formatValue((after as Record<string, unknown>)[field])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Logs() {
  const [params, setParams] = useSearchParams();
  const page = Number(params.get('page') || 1);
  const projectId = params.get('project') || '';
  const resource = params.get('resource') || '';
  const search = params.get('q') || '';
  const [expanded, setExpanded] = useState<string | null>(null);
  const set = (key: string, value: string) =>
    setParams((current) => {
      if (value) current.set(key, value);
      else current.delete(key);
      if (key !== 'page') current.delete('page');
      return current;
    });
  const projects = useRecords<{ id: string | number; project_name: string }>(R.projects, {
    size: 100,
    sort: '-updatedAt',
    fields: ['id', 'project_name'],
  });
  const query = useRecords<ChangeLog>('spm_change_logs', {
    page,
    size: 20,
    sort: '-createdAt',
    appends: ['project', 'actor'],
    filters: [
      ...(projectId ? [{ field: 'project.id', operator: 'eq' as const, value: projectId }] : []),
      ...(resource ? [{ field: 'resource', operator: 'eq' as const, value: resource }] : []),
      ...(search ? [{ field: 'action', operator: 'contains' as const, value: search }] : []),
    ],
  });
  const items = query.data?.data || [];
  return (
    <AclPage allOf={[{ resource: 'spm_change_logs', action: 'list' }]}>
      <PageTitle
        title="操作日志"
        subtitle="系统自动记录项目、任务、立项等变更的前后值，可追溯谁在什么时候改了什么。"
      />
      <div className="toolbar">
        <SearchBox value={search} onChange={(value) => set('q', value)} />
        <FilterSelect
          label="全部项目"
          value={projectId}
          options={Object.fromEntries(
            (projects.data?.data || []).map((item) => [String(item.id), item.project_name])
          )}
          onChange={(value) => set('project', value)}
        />
        <FilterSelect
          label="全部类型"
          value={resource}
          options={RESOURCES}
          onChange={(value) => set('resource', value)}
        />
      </div>
      <State
        loading={query.isLoading}
        error={query.error}
        empty={!items.length}
        retry={() => query.refetch()}
      >
        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>对象</th>
                <th>动作</th>
                <th>操作人</th>
                <th>变更字段</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <Fragment key={String(item.id)}>
                  <tr>
                    <td>{formatTime(item.createdAt)}</td>
                    <td>
                      {item.project ? (
                        <Link className="record-title" to={'/projects/' + String(item.project.id)}>
                          {item.project.project_name}
                        </Link>
                      ) : (
                        <span>{RESOURCES[String(item.resource)] || item.resource || '—'}</span>
                      )}
                      <small>
                        {RESOURCES[String(item.resource)] || item.resource} #{String(item.record_id || '')}
                      </small>
                    </td>
                    <td>{ACTIONS[String(item.action)] || item.action || '—'}</td>
                    <td>{item.actor?.nickname || item.actor?.username || '系统'}</td>
                    <td>{(item.changed_fields || []).join('、') || '—'}</td>
                    <td>
                      <button
                        className="link-button"
                        onClick={() => setExpanded(expanded === String(item.id) ? null : String(item.id))}
                      >
                        {expanded === String(item.id) ? '收起' : '详情'}
                      </button>
                    </td>
                  </tr>
                  {expanded === String(item.id) && (
                    <tr>
                      <td colSpan={6}>
                        <Diff log={item} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <Pager
          page={page}
          total={query.data?.total || 0}
          size={20}
          onChange={(value) => set('page', String(value))}
        />
      </State>
    </AclPage>
  );
}
