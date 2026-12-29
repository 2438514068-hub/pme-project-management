import { useState, useRef, type ReactNode } from 'react';
import { Link, useLocation, useOutlet, useParams } from 'react-router';
import { resolveRouteSurfaceCloseTo } from '@nocobase/portal-sdk/routing';
import { RouteDrawer } from '@/extensions/nocobase-route-surfaces';
import { AclPage, AclRegion, AclField } from '@/extensions/nocobase-acl';
import { getFileName, getFileUrl } from '@/extensions/nocobase-file-upload/file-url';
import { Pencil, Plus, Send, MessageSquare, CircleAlert, Flag } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { useRecord, useRecords, useWrite } from './data';
import {
  R,
  type Task,
  type Comment,
  type Milestone,
  taskProgressLabel,
  dateLabel,
  nameOf,
  safeReturn,
  taskMilestones,
} from './domain';
import { RemainingDays } from './RemainingDays';
import { useBusinessDay } from './use-business-day';
import { TaskLocation } from './TaskLocation';
import { Avatar, Status, Priority, State, Button, CanAccess, useOpen, Pager } from './ui';
export default function TaskDetail() {
  const { taskId, projectId } = useParams(),
    loc = useLocation(),
    nested = useOutlet();
  const record = useRecord<Task>(R.tasks, taskId, [
    'project',
    'task_owner',
    'deputy_owner',
    'createdBy',
    'updatedBy',
    'milestones',
    'progress_evidence',
    'completion_evidence',
  ]);
  const fallback =
    (projectId ? '/projects/' + projectId : loc.pathname.split('/show/')[0]) + loc.search + loc.hash;
  const returnTo = useRef(
    safeReturn(resolveRouteSurfaceCloseTo(loc.state, { pathname: fallback }), fallback)
  ).current;
  return (
    <RouteDrawer
      title={
        <CanAccess resource={R.tasks} action="get" id={taskId} field="task_name" fallback="任务详情">
          <span className="break-all">
            <span className="sr-only">任务名称：</span>
            {record.data?.data?.task_name || '任务详情'}
          </span>
        </CanAccess>
      }
      closeLabel="关闭任务"
      closeTo={returnTo}
      nested={nested}
      className="task-detail-drawer"
    >
      <AclPage allOf={[{ resource: R.tasks, action: 'get', id: taskId }]}>
        <State loading={record.isLoading} error={record.error} retry={() => record.refetch()}>
          {record.data?.data && (
            <div className="task-detail-scroll" role="region" aria-label="任务详情内容" tabIndex={0} inert={Boolean(nested)}>
              <TaskContent key={record.data.data.id} task={record.data.data} />
            </div>
          )}
        </State>
      </AclPage>
    </RouteDrawer>
  );
}
function TaskField({ field, label, children }: { field: keyof Task; label: string; children: ReactNode }) {
  if (children == null || children === '') return null;
  return (
    <AclField resource={R.tasks} action="get" field={field}>
      <div className="min-w-0">
        <span>{label}</span>
        <div className="min-w-0 wrap-anywhere">{children}</div>
      </div>
    </AclField>
  );
}

function MilestoneField({
  field,
  label,
  children,
  wide,
}: {
  field: keyof Milestone;
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <AclField resource={R.milestones} action="list" field={field}>
      <div className={'min-w-0' + (wide ? ' wide' : '')}>
        <dt className="text-muted-foreground">{label}</dt>
        <dd className="mt-1 whitespace-pre-wrap wrap-anywhere">{children ?? '—'}</dd>
      </div>
    </AclField>
  );
}

function TaskDeadline({ task }: { task: Task }) {
  const currentDay = useBusinessDay();
  if (!task.due_date) return null;
  return (
    <AclField resource={R.tasks} action="get" field="task_status">
      <RemainingDays
        plannedDate={task.due_date}
        status={task.task_status}
        currentDay={currentDay}
        className="ml-2"
      />
    </AclField>
  );
}

function TaskMilestoneList({ task }: { task: Task }) {
  const open = useOpen();
  const query = useRecords<Milestone>(R.milestones, {
    scope: 'record',
    size: 100,
    filters: [{ field: 'task_id', operator: 'eq', value: task.id }],
    sort: 'planned_finish_date',
    appends: ['owner', 'completion_evidence'],
  });
  const milestones = query.data?.data ?? taskMilestones(task);
  return (
    <AclField resource={R.tasks} action="get" field="milestones">
      <AclField resource={R.milestones} action="list" field="milestone_name">
        <section className="detail-section">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <h3><Flag size={15} aria-hidden />里程碑</h3>
            <CanAccess resource={R.milestones} action="create">
              <Button size="sm" variant="outline" onClick={() => open('milestone/create')}>
                <Plus size={14} />
                新增里程碑
              </Button>
            </CanAccess>
          </header>
          {!milestones.length && <p className="form-help">暂未添加里程碑，点击“新增里程碑”为该任务添加里程碑。</p>}
          <ul className="grid gap-3">
            {milestones.map((milestone) => (
              <li key={milestone.id} className="min-w-0 rounded-lg bg-muted/50 p-3 wrap-anywhere">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CanAccess resource={R.projects} action="get" id={task.project_id} fallback={milestone.milestone_name}>
                    <Link className="work-link" to={`/projects/${task.project_id}?tab=tasks#milestone-${milestone.id}`}>
                      {milestone.milestone_name}
                    </Link>
                  </CanAccess>
                  <div className="flex items-center gap-1">
                    <AclField resource={R.milestones} action="list" field="status">
                      <Status type="milestone" value={milestone.status} />
                    </AclField>
                    <CanAccess resource={R.milestones} action="update" id={milestone.id}>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={'编辑里程碑' + milestone.milestone_name}
                        onClick={() => open('milestone/' + milestone.id)}
                      >
                        <Pencil size={14} />
                      </Button>
                    </CanAccess>
                  </div>
                </div>
                <dl className="work-grid mt-3">
                  <MilestoneField field="milestone_benefit" label="里程碑收益" wide>
                    {milestone.milestone_benefit || '—'}
                  </MilestoneField>
                  <MilestoneField field="owner_id" label="责任人">
                    <Avatar person={milestone.owner} />
                  </MilestoneField>
                  <MilestoneField field="planned_start_date" label="计划开始时间">
                    {dateLabel(milestone.planned_start_date)}
                  </MilestoneField>
                  <MilestoneField field="planned_finish_date" label="计划完成日期">
                    {dateLabel(milestone.planned_finish_date)}
                  </MilestoneField>
                  <MilestoneField field="actual_start_date" label="实际开始日期">
                    {dateLabel(milestone.actual_start_date)}
                  </MilestoneField>
                  <MilestoneField field="actual_finish_date" label="实际完成日期">
                    {dateLabel(milestone.actual_finish_date)}
                  </MilestoneField>
                  <MilestoneField field="completion_evidence" label="完成佐证附件" wide>
                    {milestone.completion_evidence?.length ? (
                      milestone.completion_evidence.map((file) => (
                        <a
                          key={file.id}
                          className="block text-primary underline"
                          href={getFileUrl(file) || undefined}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {getFileName(file)}
                        </a>
                      ))
                    ) : (
                      <span className="text-muted-foreground">暂无</span>
                    )}
                  </MilestoneField>
                </dl>
              </li>
            ))}
          </ul>
        </section>
      </AclField>
    </AclField>
  );
}

function TaskContent({ task: t }: { task: Task }) {
  const open = useOpen();
  return (
    <div className="detail-body task-brief">
      <div className="detail-action-row flex-wrap">
        <AclField resource={R.tasks} action="get" field="project_id">
          <CanAccess resource={R.projects} action="get" id={t.project_id} field="project_name">
            <Link className="work-link min-w-0 wrap-anywhere" to={'/projects/' + t.project_id}>
              <span className="sr-only">所属项目</span>
              {t.project?.project_name || '查看项目'}
            </Link>
          </CanAccess>
        </AclField>
        <span className="toolbar-spacer" />
        <CanAccess resource={R.tasks} action="update" id={t.id}>
          <Button size="sm" variant="outline" onClick={() => open('edit')}>
            <Pencil size={14} />
            编辑
          </Button>
        </CanAccess>
      </div>
      <section className="task-focus" aria-label="执行概况">
        <div className="work-grid">
          <TaskField field="task_status" label="任务状态">
            <Status value={t.task_status} dueDate={t.due_date} />
          </TaskField>
          {t.priority_level && (
            <TaskField field="priority_level" label="重要紧急程度">
              <Priority value={t.priority_level} />
            </TaskField>
          )}
          <TaskField field="start_date" label="计划开始">{dateLabel(t.start_date)}</TaskField>
          <TaskField field="due_date" label="计划完成">
            {dateLabel(t.due_date)}
            <TaskDeadline task={t} />
          </TaskField>
          <TaskField field="actual_start_date" label="实际开始">
            {t.actual_start_date ? dateLabel(t.actual_start_date) : '未填写'}
          </TaskField>
          <TaskField field="completed_date" label="实际完成">
            {t.completed_date ? dateLabel(t.completed_date) : '未填写'}
          </TaskField>
          {t.task_progress != null && (
            <TaskField field="task_progress" label="执行进度">{taskProgressLabel(t)}</TaskField>
          )}
          <div>
            <span>制程 / 区域</span>
            <div><TaskLocation task={t} action="get" /></div>
          </div>
        </div>
        <div className="work-grid people-grid mt-4 border-t pt-4">
          <TaskField field="task_owner_id" label="任务负责人"><Avatar person={t.task_owner} /></TaskField>
          <TaskField field="deputy_owner_id" label="任务负责人_副手"><Avatar person={t.deputy_owner} /></TaskField>
        </div>
        {t.sample_blocker?.trim() && (
          <AclField resource={R.tasks} action="get" field="sample_blocker">
            <div className="work-blocker has-blocker">
              <h3><CircleAlert size={15} aria-hidden />任务卡点</h3>
              <p>{t.sample_blocker}</p>
            </div>
          </AclField>
        )}
      </section>
      <TaskMilestoneList task={t} />
      {t.description_text?.trim() && (
        <AclField resource={R.tasks} action="get" field="description_text">
          <section className="detail-section">
            <h3>任务背景</h3>
            <div className="markdown">
              <ReactMarkdown>{t.description_text}</ReactMarkdown>
            </div>
          </section>
        </AclField>
      )}
      {t.task_benefit?.trim() && (
        <AclField resource={R.tasks} action="get" field="task_benefit">
          <section className="detail-section min-w-0">
            <h3>任务收益</h3>
            <p className="whitespace-pre-wrap wrap-anywhere">{t.task_benefit}</p>
          </section>
        </AclField>
      )}
      <AclField resource={R.tasks} action="get" field="comments">
        <AclRegion resource={R.comments} action="list">
          <Comments task={t} />
        </AclRegion>
      </AclField>
      <details className="record-audit">
        <summary>操作记录</summary>
        <div className="work-grid">
          <TaskField field="createdAt" label="创建时间">
            {t.createdAt && new Date(t.createdAt).toLocaleString('zh-CN')}
          </TaskField>
          <TaskField field="createdBy" label="创建人">
            {t.createdBy && nameOf(t.createdBy)}
          </TaskField>
          <TaskField field="updatedAt" label="更新时间">
            {t.updatedAt && new Date(t.updatedAt).toLocaleString('zh-CN')}
          </TaskField>
          <TaskField field="updatedBy" label="更新人">
            {t.updatedBy && nameOf(t.updatedBy)}
          </TaskField>
        </div>
      </details>
    </div>
  );
}

function Comments({ task }: { task: Task }) {
  const [text, setText] = useState(''),
    [page, setPage] = useState(1),
    query = useRecords<Comment>(R.comments, {
      scope: 'record',
      page,
      size: 15,
      filters: [{ field: 'task_id', operator: 'eq', value: task.id }],
      sort: '-createdAt',
      appends: ['createdBy'],
    }),
    write = useWrite(R.comments);
  return (
    <section className="detail-section">
      <header>
        <h3>
          <MessageSquare size={15} />
          任务评论 <small>{query.data?.total || 0}</small>
        </h3>
      </header>
      <CanAccess resource={R.comments} action="create">
        <form
          className="comment-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            try {
              await write.mutateAsync({ values: { task_id: task.id, content: text.trim() } });
              setText('');
              setPage(1);
            } catch {
              /* The shared mutation displays the server error. */
            }
          }}
        >
          <textarea
            value={text}
            aria-label="讨论内容"
            onChange={(e) => setText(e.target.value)}
            placeholder="记录执行反馈、图纸变更或需要协助的事项…"
            rows={3}
            maxLength={10000}
          />
          <Button size="sm" disabled={!text.trim() || write.isPending} type="submit">
            <Send size={13} />
            {write.isPending ? '发送中…' : '发送'}
          </Button>
        </form>
      </CanAccess>
      <State loading={query.isLoading} error={query.error} retry={() => query.refetch()}>
        {query.data?.data.map((c) => (
          <article className="comment" key={c.id}>
            <span className="avatar">{nameOf(c.createdBy).slice(-2)}</span>
            <div>
              <header>
                <strong>{nameOf(c.createdBy)}</strong>
                <time>{c.createdAt ? new Date(c.createdAt).toLocaleString('zh-CN') : '—'}</time>
              </header>
              <ReactMarkdown>{c.content}</ReactMarkdown>
            </div>
          </article>
        ))}
        {(query.data?.total || 0) > 15 && (
          <Pager page={page} total={query.data?.total || 0} size={15} onChange={setPage} />
        )}
      </State>
    </section>
  );
}
