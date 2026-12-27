import { useMemo } from 'react';
import { Link } from 'react-router';
import { useGetIdentity } from '@refinedev/core';
import { AclPage } from '@/extensions/nocobase-acl';
import { useRecords } from './data';
import {
  R,
  type Project,
  type Task,
  type Milestone,
  type Member,
  projectStates,
  taskDisplayStates,
  effectiveProjectState,
  effectiveTaskState,
  milestoneStates,
  taskOverdue,
  priorities,
  projectPriorities,
  normalizeProjectPriority,
  dateLabel,
  today,
  taskProgress,
  taskMilestones,
} from './domain';
import { RQ, requestStateLabel } from './w1';
import { PageTitle, Section, State, Progress, Status, Avatar, Priority } from './ui';
import { assignedTaskFilter } from './task-query';

type ChangeRow = {
  id: string | number;
  change_no?: string;
  title?: string;
  status?: string;
  change_type?: string;
  projectId?: string | number;
};

const cardStyle: React.CSSProperties = {
  background: '#fff',
  border: '1px solid #eceef2',
  borderRadius: 12,
  padding: '14px 16px',
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};
const cardValue: React.CSSProperties = { fontSize: 26, fontWeight: 700, color: '#1f2329' };
const cardHint: React.CSSProperties = { fontSize: 12, color: '#8c8c8c' };
const gridStyle = (min: number): React.CSSProperties => ({
  display: 'grid',
  gridTemplateColumns: `repeat(auto-fit, minmax(${min}px, 1fr))`,
  gap: 12,
});
const muted: React.CSSProperties = { color: '#8c8c8c', fontSize: 12 };

function BarList({ items }: { items: Array<{ label: string; value: number; color?: string }> }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.map((it) => (
        <div
          key={it.label}
          style={{ display: 'grid', gridTemplateColumns: '110px 1fr 32px', gap: 10, alignItems: 'center' }}
        >
          <span style={{ fontSize: 12, color: '#595959' }}>{it.label}</span>
          <span style={{ height: 8, background: '#f0f2f5', borderRadius: 4, overflow: 'hidden' }}>
            <i
              style={{
                display: 'block',
                height: '100%',
                width: `${(it.value / max) * 100}%`,
                background: it.color || '#1677ff',
                borderRadius: 4,
              }}
            />
          </span>
          <strong style={{ fontSize: 12, fontWeight: 600 }}>{it.value}</strong>
        </div>
      ))}
    </div>
  );
}

function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    <div className="data-table-wrap">
      <table className="data-table">{children}</table>
    </div>
  );
}

function memberRoleLabel(m: Member | undefined, isOwner = false) {
  const role = (m as (Member & { role_type?: string }) | undefined)?.role_type;
  if (!role) return isOwner ? '项目负责人' : '—';
  return role === 'manager' ? '项目经理' : role === 'viewer' ? '观察者' : '项目成员';
}

export default function MyReports() {
  const identity = useGetIdentity<{ id?: string | number; nickname?: string }>();
  const me = identity.data?.id ? String(identity.data.id) : '';
  const enabled = Boolean(me);
  const now = today();

  const members = useRecords<Member>(R.members, {
    size: 200,
    enabled,
    filters: [{ field: 'employee_id', operator: 'eq', value: me }],
  });
  const projects = useRecords<Project>(R.projects, {
    size: 200,
    enabled,
    appends: ['project_owner', 'project_type'],
    sort: '-updatedAt',
  });
  const tasks = useRecords<Task>(R.tasks, {
    size: 200,
    enabled,
    appends: [
      'project',
      'task_owner',
      'deputy_owner',
      'milestones',
    ],
    filters: assignedTaskFilter(me),
    sort: 'due_date',
  });
  const requests = useRecords<{
    id: string | number;
    request_no?: string;
    title?: string;
    status?: string;
    planned_end_date?: string;
    applicant?: { nickname?: string };
  }>(RQ.requests, {
    size: 100,
    enabled,
    filters: [{ field: 'status', operator: 'eq', value: 'submitted' }],
    sort: 'submitted_at',
  });
  const changes = useRecords<ChangeRow>('spm_change_requests', {
    size: 100,
    enabled,
    filters: [{ field: 'status', operator: 'eq', value: 'submitted' }],
    sort: 'createdAt',
  });
  const myClaims = useRecords<{
    id: string | number;
    request_no?: string;
    title?: string;
    status?: string;
    planned_end_date?: string;
    submitted_at?: string;
    planned_start_date?: string;
  }>(RQ.requests, {
    size: 100,
    enabled,
    filters: [{ field: 'applicantId', operator: 'eq', value: me }],
    sort: '-createdAt',
  });
  const milestones = useRecords<Milestone>(R.milestones, {
    size: 200,
    enabled,
    appends: ['project'],
    filters: [{ field: 'owner_id', operator: 'eq', value: me }],
  });

  const myProjectIds = useMemo(
    () => new Set((members.data?.data || []).map((m) => String(m.project_id))),
    [members.data]
  );
  const myProjects = useMemo(
    () =>
      (projects.data?.data || []).filter(
        (p) => String(p.project_owner_id || '') === me || myProjectIds.has(String(p.id))
      ),
    [projects.data, myProjectIds, me]
  );
  const myTasks = tasks.data?.data || [];
  const openTasks = useMemo(
    () => myTasks.filter((t) => !['completed', 'cancelled'].includes(String(t.task_status))),
    [myTasks]
  );
  const overdueTasks = useMemo(
    () => openTasks.filter((t) => taskOverdue(t, now)),
    [openTasks, now]
  );
  const weekTasks = useMemo(() => {
    const end = new Date(now);
    end.setDate(end.getDate() + 7);
    const endStr = end.toISOString().slice(0, 10);
    return openTasks.filter((t) => t.due_date && String(t.due_date) >= now && String(t.due_date) <= endStr);
  }, [openTasks, now]);
  const myRequests = useMemo(
    () =>
      (requests.data?.data || []).filter(
        (r) => String((r as { applicantId?: string }).applicantId || '') !== me
      ),
    [requests.data, me]
  );
  const myChanges = changes.data?.data || [];
  const dueMilestones = useMemo(
    () => (milestones.data?.data || []).filter((m) => String(m.status) !== 'completed'),
    [milestones.data]
  );
  const inProgressProjects = myProjects.filter(
    (p) => !['completed', 'cancelled'].includes(effectiveProjectState(p, now))
  );
  const myApprovalsCount = myRequests.length + myChanges.length;

  const todoRows = useMemo(() => {
    const rows: Array<{
      key: string;
      kind: string;
      title: string;
      sub: string;
      deadline: string;
      status: string;
      progress?: number;
      to: string;
    }> = [];
    overdueTasks.forEach((t) =>
      rows.push({
        key: 'task-over-' + t.id,
        kind: '逾期任务',
        title: t.task_name,
        sub: t.project?.project_name || '—',
        deadline: dateLabel(t.due_date),
        status: '已逾期',
        progress: taskMilestones(t).length ? taskProgress(t) : undefined,
        to: t.project_id ? `/projects/${t.project_id}?tab=tasks` : '/tasks',
      })
    );
    weekTasks
      .filter((t) => !overdueTasks.some((o) => o.id === t.id))
      .forEach((t) =>
        rows.push({
          key: 'task-week-' + t.id,
          kind: '本周到期',
          title: t.task_name,
          sub: t.project?.project_name || '—',
          deadline: dateLabel(t.due_date),
          status: '进行中',
          progress: taskMilestones(t).length ? taskProgress(t) : undefined,
          to: t.project_id ? `/projects/${t.project_id}?tab=tasks` : '/tasks',
        })
      );
    myRequests.forEach((r) =>
      rows.push({
        key: 'req-' + r.id,
        kind: '待审批立项',
        title: r.title || '立项申请',
        sub: r.request_no || '',
        deadline: dateLabel(r.planned_end_date),
        status: '待审批',
        to: '/dispatch',
      })
    );
    myChanges.forEach((c) =>
      rows.push({
        key: 'chg-' + c.id,
        kind: '待审批变更',
        title: c.title || '变更申请',
        sub: c.change_no || '',
        deadline: '—',
        status: '待审批',
        to: c.projectId ? `/projects/${c.projectId}?tab=changeRequests` : '/projects',
      })
    );
    dueMilestones.forEach((m) =>
      rows.push({
        key: 'ms-' + m.id,
        kind: '我负责的里程碑',
        title: m.milestone_name,
        sub: m.project?.project_name || '—',
        deadline: dateLabel(m.planned_finish_date),
        status: milestoneStates[m.status as keyof typeof milestoneStates] || '待安排',
         to: m.project_id ? `/projects/${m.project_id}?tab=tasks#milestone-${m.id}` : '/projects',
      })
    );
    return rows;
  }, [overdueTasks, weekTasks, myRequests, myChanges, dueMilestones]);

  const projectBars = useMemo(
    () =>
      Object.entries(projectStates).map(([key, label]) => ({
        label,
        value: myProjects.filter((p) => effectiveProjectState(p, now) === key).length,
        color: key === 'overdue' ? '#f5222d' : key === 'completed' ? '#52c41a' : '#1677ff',
      })),
    [myProjects, now]
  );
  const taskBars = useMemo(
    () =>
      Object.entries(taskDisplayStates).map(([key, label]) => ({
        label,
        value: myTasks.filter((t) => effectiveTaskState(t, now) === key).length,
        color:
          key === 'completed'
            ? '#52c41a'
            : key === 'overdue'
              ? '#f5222d'
              : key === 'in_progress'
                ? '#1677ff'
                : '#bfbfbf',
      })),
    [myTasks, now]
  );
  const projectPriorityBars = useMemo(
    () =>
      Object.entries(projectPriorities).map(([key, label]) => ({
        label,
        value: myProjects.filter((p) => normalizeProjectPriority(p.priority_level) === key).length,
        color:
          key === 'important_urgent'
            ? '#f5222d'
            : key === 'important_not_urgent'
            ? '#fa8c16'
            : key === 'urgent_not_important'
            ? '#1677ff'
            : '#bfbfbf',
      })),
    [myProjects]
  );

  const loading =
    members.isLoading || projects.isLoading || tasks.isLoading || requests.isLoading || changes.isLoading;
  const error = members.error || projects.error || tasks.error || requests.error || changes.error;

  return (
    <AclPage allOf={[{ resource: R.projects, action: 'list' }]}>
      <PageTitle
        title="我的报表"
        subtitle={`当前登录人（${
          identity.data?.nickname || me || '—'
        }）的专属工作视图：待办、项目与任务情况。`}
      />
      <State
        loading={loading}
        error={error}
        retry={() => {
          members.refetch();
          projects.refetch();
          tasks.refetch();
          requests.refetch();
          changes.refetch();
        }}
      >
        <>
          <div style={{ ...gridStyle(170), marginBottom: 14 }}>
            <div style={cardStyle}>
              <span style={cardHint}>我的项目</span>
              <span style={cardValue}>{myProjects.length}</span>
              <span style={cardHint}>在办 {inProgressProjects.length} 个</span>
            </div>
            <div style={cardStyle}>
              <span style={cardHint}>我的任务（未完成）</span>
              <span style={cardValue}>{openTasks.length}</span>
              <span style={cardHint}>共分配 {myTasks.length} 个</span>
            </div>
            <div style={cardStyle}>
              <span style={cardHint}>逾期任务</span>
              <span style={{ ...cardValue, color: overdueTasks.length ? '#f5222d' : undefined }}>
                {overdueTasks.length}
              </span>
              <span style={cardHint}>本周到期 {weekTasks.length} 个</span>
            </div>
            <div style={cardStyle}>
              <span style={cardHint}>待我审批</span>
              <span style={cardValue}>{myApprovalsCount}</span>
              <span style={cardHint}>
                立项 {myRequests.length} · 变更 {myChanges.length}
              </span>
            </div>
            <div style={cardStyle}>
              <span style={cardHint}>我负责的里程碑</span>
              <span style={cardValue}>{dueMilestones.length}</span>
              <span style={cardHint}>未完成</span>
            </div>
          </div>

          <Section title="我的待办">
            <State loading={false} error={undefined} empty={!todoRows.length} retry={() => {}}>
              <TableWrap>
                <thead>
                  <tr>
                    <th>类型</th>
                    <th>事项</th>
                    <th>关联</th>
                    <th>截止</th>
                    <th>状态</th>
                  </tr>
                </thead>
                <tbody>
                  {todoRows.map((row) => (
                    <tr key={row.key}>
                      <td>
                        <small style={muted}>{row.kind}</small>
                      </td>
                      <td>
                        <Link className="record-title" to={row.to}>
                          {row.title}
                        </Link>
                      </td>
                      <td>{row.sub || '—'}</td>
                      <td>{row.deadline}</td>
                      <td>
                        {row.status}
                        {row.progress != null && (
                          <small style={{ display: 'block', color: '#667085' }}>
                            任务进展 {row.progress}%
                          </small>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </State>
          </Section>

          <Section title="我的项目">
            <State loading={false} error={undefined} empty={!myProjects.length} retry={() => {}}>
              <TableWrap>
                <thead>
                  <tr>
                    <th>项目</th>
                    <th>类型</th>
                    <th>制程</th>
                    <th>收益</th>
                    <th>状态</th>
                    <th>我的角色</th>
                    <th>负责人</th>
                    <th>进度</th>
                    <th>优先级</th>
                    <th>计划结束</th>
                  </tr>
                </thead>
                <tbody>
                  {myProjects.map((p) => {
                    const mine = (members.data?.data || []).find(
                      (m) => String(m.project_id) === String(p.id)
                    );
                    return (
                      <tr key={p.id}>
                        <td>
                          <Link className="record-title" to={'/projects/' + String(p.id)}>
                            {p.project_name}
                          </Link>
                          <small>{p.project_no}</small>
                        </td>
                        <td>
                          {(p as Project & { project_type?: { name?: string } }).project_type?.name || '—'}
                        </td>
                        <td>{p.process_code || '—'}</td>
                        <td>{p.project_benefit || '—'}</td>
                        <td>
                          <Status type="project" value={p.project_status} plannedEnd={p.planned_end_date} />
                        </td>
                        <td>
                          {mine || String(p.project_owner_id || '') === me
                            ? memberRoleLabel(mine, String(p.project_owner_id || '') === me)
                            : '—'}
                        </td>
                        <td>
                          <Avatar person={p.project_owner} />
                        </td>
                        <td>
                          <Progress value={p.project_progress} />
                        </td>
                        <td>
                          <Priority value={p.priority_level} kind="project" />
                        </td>
                        <td>{dateLabel(p.planned_end_date)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            </State>
          </Section>

          <Section title="我的立项申请">
            <State
              loading={myClaims.isLoading}
              error={myClaims.error}
              empty={!(myClaims.data?.data || []).length}
              retry={() => myClaims.refetch()}
            >
              <TableWrap>
                <thead>
                  <tr>
                    <th>申请编号</th>
                    <th>项目名称</th>
                    <th>状态</th>
                    <th>计划完成</th>
                    <th>提交时间</th>
                  </tr>
                </thead>
                <tbody>
                  {(myClaims.data?.data || []).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link className="record-title" to="/dispatch">
                          {r.request_no || '—'}
                        </Link>
                      </td>
                      <td>{r.title}</td>
                      <td>{requestStateLabel(String(r.status))}</td>
                      <td>{dateLabel(r.planned_end_date)}</td>
                      <td>{dateLabel(r.submitted_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </State>
          </Section>

          <div style={{ ...gridStyle(320), marginTop: 14 }}>
            <div style={{ ...cardStyle, gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>我的项目状态分布</h3>
              <BarList items={projectBars} />
            </div>
            <div style={{ ...cardStyle, gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>我的项目优先级分布</h3>
              <BarList items={projectPriorityBars} />
            </div>
            <div style={{ ...cardStyle, gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>我的任务状态分布</h3>
              <BarList items={taskBars} />
            </div>
            <div style={{ ...cardStyle, gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 14 }}>重要紧急程度（未完成任务）</h3>
              <BarList
                items={Object.entries(priorities).map(([key, label]) => ({
                  label,
                  value: openTasks.filter((t) => String(t.priority_level) === key).length,
                  color: key === 'urgent' ? '#f5222d' : key === 'high' ? '#fa8c16' : '#1677ff',
                }))}
              />
            </div>
          </div>
        </>
      </State>
    </AclPage>
  );
}
