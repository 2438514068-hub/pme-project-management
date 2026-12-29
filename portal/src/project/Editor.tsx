import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { useGetIdentity, useWarnAboutChange } from '@refinedev/core';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import { useRouteSurfaceClose, resolveRouteSurfaceCloseTo } from '@nocobase/portal-sdk/routing';
import {
  RouteDrawer,
  RouteDrawerFooter,
  useRefineUnsavedChangesGuard,
} from '@/extensions/nocobase-route-surfaces';
import { AclField } from '@/extensions/nocobase-acl';
import { AccessDenied } from '@/components/access-control/access-denied';
import { useRecords, useRecord, useWrite } from './data';
import { Field, FormSection, State, Button, CanAccess, useOpen } from './ui';
import {
  R,
  type Project,
  type Task,
  type Milestone,
  type Id,
  type Member,
  today,
  safeReturn,
  validDates,
  messageOf,
  taskStates,
  priorities,
  projectPriorities,
  defaultProjectPriority,
  milestoneStates,
  taskMilestones,
} from './domain';
import { buildProjectPayload } from './project-payload';
import {
  buildTaskPayload, evidenceDescriptor, evidenceFields, isTaskCollaboratorField, taskDateError,
} from './task-payload';
import { processOptions, regionOptions } from './workspace-scope';
import { FileUploadField } from '@/extensions/nocobase-file-upload/file-upload-field';
import { normalizeFileFieldValue } from '@/extensions/nocobase-file-upload/form-value';
import type { NocoBaseFileRecord } from '@/extensions/nocobase-file-upload/types';
import { PersonSelect } from './PersonSelect';
import { linkedActualDateFields } from './work-actual-dates';
import { workflowApi } from './workflow-api';
import { useStaffMe } from './staff-api';
import { SearchSelect } from './SearchSelect';
type Values = Record<string, unknown>;
type MilestoneDraft = {
  key: string;
  milestone_name: string;
  status: string;
  milestone_benefit: string;
  owner_id: string | number | null;
  planned_start_date: string;
  planned_finish_date: string;
  actual_start_date: string;
  actual_finish_date: string;
  completion_evidence: NocoBaseFileRecord[];
};
let draftSequence = 0;
function newMilestoneDraft(): MilestoneDraft {
  draftSequence += 1;
  return {
    key: `milestone-draft-${draftSequence}`,
    milestone_name: '',
    status: 'planned',
    milestone_benefit: '',
    owner_id: null,
    planned_start_date: '',
    planned_finish_date: '',
    actual_start_date: '',
    actual_finish_date: '',
    completion_evidence: [],
  };
}
function resolveEditor(path: string, params: Readonly<Record<string, string | undefined>>) {
  if (path.endsWith('/acceptance'))
    return {
      kind: 'acceptance',
      resource: R.projects,
      id: params.projectId,
      title: '登记完成',
    };
  if (path.includes('/milestone/'))
    return {
      kind: 'milestone',
      resource: R.milestones,
      id: params.milestoneId,
      title: params.milestoneId ? '编辑里程碑' : '新增里程碑',
    };
  if (path.includes('/member/'))
    return { kind: 'member', resource: R.members, id: undefined, title: '添加项目成员' };
  if (path.startsWith('/projects') && !path.includes('/task/'))
    return {
      kind: 'project',
      resource: R.projects,
      id: params.projectId,
      title: params.projectId ? '编辑项目' : '新建项目',
    };
  return {
    kind: 'task',
    resource: R.tasks,
    id: params.taskId,
    title: params.taskId ? '编辑任务' : '新建任务',
  };
}
export default function Editor() {
  const location = useLocation();
  // Each URL owns its form and return destination, including consecutive editors.
  return <EditorSurface key={location.pathname} />;
}
function EditorSurface() {
  const loc = useLocation(),
    params = useParams(),
    spec = resolveEditor(loc.pathname, params),
    navigate = useNavigate(),
    guard = useRefineUnsavedChangesGuard();
  let fallback = params.projectId
    ? '/projects/' + params.projectId
    : loc.pathname.split('/').slice(0, 2).join('/');
  if (loc.pathname.includes('/milestone/')) fallback = loc.pathname.slice(0, loc.pathname.indexOf('/milestone/'));
  else if (params.taskId && loc.pathname.endsWith('/edit')) fallback = loc.pathname.slice(0, -5);
  fallback += loc.search + loc.hash;
  const closeTo = safeReturn(resolveRouteSurfaceCloseTo(loc.state, { pathname: fallback }), fallback);
  return (
    <>
      <RouteDrawer
        title={spec.title}
        closeLabel="关闭编辑"
        closeTo={closeTo}
        beforeClose={guard.beforeClose}
        className={'pme-form-drawer' + (spec.kind === 'project' || spec.kind === 'task' ? ' pme-form-drawer-wide' : '')}
      >
        <CanAccess
          resource={spec.resource}
          action={spec.id ? 'update' : 'create'}
          id={spec.id}
          fallback={<AccessDenied />}
        >
          <EditorForm
            spec={spec}
            onSaved={(createdTaskId) => {
              if (createdTaskId && spec.kind === 'task' && !spec.id && params.projectId) {
                navigate(`/projects/${params.projectId}/task/show/${createdTaskId}?tab=tasks`, { replace: true });
              } else {
                navigate(closeTo, { replace: true });
              }
            }}
          />
        </CanAccess>
      </RouteDrawer>
      {guard.confirmation}
    </>
  );
}
function EditorForm({
  spec,
  onSaved,
}: {
  spec: ReturnType<typeof resolveEditor>;
  onSaved: (createdTaskId?: Id) => void;
}) {
  const params = useParams(),
    close = useRouteSurfaceClose(),
    can = useAclEvaluator();
  const projectKind = spec.kind === 'project' || spec.kind === 'acceptance';
  const identity = useGetIdentity<{ id?: string | number }>();
  const staff = useStaffMe();
  const canSetMemberRole = staff.data?.admin === true;
  const me = identity.data?.id == null ? '' : String(identity.data.id);
  const write = useWrite(spec.resource),
    milestoneWrite = useWrite(R.milestones),
    record = useRecord<Project | Task | Milestone | Member>(
      spec.resource,
      spec.id,
      projectKind
        ? ['project_type', 'project_owner', 'project_deputy_owner', ...(spec.id ? ['completion_evidence'] : [])]
        : spec.kind === 'task'
          ? [...evidenceFields, 'milestones', 'task_owner', 'deputy_owner']
          : [...evidenceFields, 'task']
    );
  const sourceTask = useRecord<Task>(R.tasks, spec.kind === 'milestone' ? params.taskId : undefined);
  const { setWarnWhen } = useWarnAboutChange();
  const defaults: Values =
    projectKind
      ? {
          projectTypeId: '',
          project_status: spec.kind === 'acceptance' ? 'completed' : 'todo',
          priority_level: defaultProjectPriority,
          project_progress: spec.kind === 'acceptance' ? 100 : 0,
          archived: false,
          start_date: today(),
          completion_evidence: [],
        }
      : spec.kind === 'task'
      ? {
          task_status: 'todo',
          priority_level: 'medium',
          start_date: today(),
          project_id: params.projectId || '',
        }
      : spec.kind === 'milestone'
      ? {
          project_id: params.projectId || '',
          task_id: params.taskId || '',
          status: 'planned',
          planned_start_date: today(),
        }
      : spec.kind === 'member'
      ? { project_id: params.projectId || '', join_date: today() }
      : {};
  const form = useForm<Values>({ defaultValues: defaults }),
    [hydrated, setHydrated] = useState<string | undefined>(undefined);
  const open = useOpen();
  const { dirtyFields } = form.formState;
  const createdTaskId = useRef<Id | undefined>(undefined);
  const createdDraftKeys = useRef<Set<string>>(new Set());
  const [milestoneDrafts, setMilestoneDrafts] = useState<MilestoneDraft[]>(() =>
    spec.kind === 'task' && !spec.id ? [newMilestoneDraft()] : []
  );
  const [workflowReason, setWorkflowReason] = useState('');
  const [workflowBusy, setWorkflowBusy] = useState(false);
  const canCreateMilestone = can({ resource: R.milestones, action: 'create' });
  const existingMilestones =
    spec.kind === 'task' && spec.id && record.data?.data ? taskMilestones(record.data.data as Task) : [];
  const pendingMilestoneDrafts = milestoneDrafts.filter(
    (row) =>
      row.milestone_name.trim() ||
      row.milestone_benefit.trim() ||
      row.owner_id != null ||
      row.planned_start_date ||
      row.planned_finish_date ||
      row.actual_start_date ||
      row.actual_finish_date ||
      row.completion_evidence.length
  );
  function updateMilestoneDraft<K extends keyof Omit<MilestoneDraft, 'key'>>(
    key: string,
    field: K,
    value: MilestoneDraft[K]
  ) {
    setMilestoneDrafts((rows) => rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  }
  useEffect(() => {
    if (spec.id && record.data?.data && hydrated !== spec.id) {
      const values = { ...record.data.data } as unknown as Values;
      if (projectKind) {
        values.project_progress = Math.round(
          Number((record.data.data as Project).project_progress || 0) * 100
        );
        const data = record.data.data as Project;
        const type = data.project_type;
        values.projectTypeId =
          data.projectTypeId ?? (type && typeof type === 'object' ? type.id : type) ?? '';
        values.archived = Boolean(data.archived);
        values.completion_evidence = normalizeFileFieldValue(data.completion_evidence || []);
        if (spec.kind === 'acceptance') {
          values.project_status = 'completed';
          values.project_progress = 100;
          Object.assign(values, linkedActualDateFields('project', values, 'project_status', today()));
        }
      } else {
        values.completion_evidence = normalizeFileFieldValue(
          (record.data.data as Task).completion_evidence || []
        );
        values.progress_evidence = normalizeFileFieldValue(
          (record.data.data as Task).progress_evidence || []
        );
      }
      form.reset(values);
      setHydrated(spec.id);
    }
  }, [spec.id, spec.kind, projectKind, record.data, form, hydrated]);
  useEffect(() => {
    setWarnWhen(form.formState.isDirty);
    return () => setWarnWhen(false);
  }, [form.formState.isDirty, setWarnWhen]);
  const projectId =
      (form.watch('project_id') as string | number | undefined) ||
      params.projectId ||
      sourceTask.data?.data?.project_id;
  const projects = useRecords<Project>(R.projects, {
    enabled: spec.kind === 'task' && !spec.id,
    size: 200,
    sort: 'project_name',
    fields: ['id', 'project_name'],
  });
  const taskProject = useRecord<Project>(
    R.projects,
    ['task', 'member', 'milestone'].includes(spec.kind) && projectId ? projectId : undefined
  );
  const types = useRecords<{ id: string | number; name: string }>('spm_project_types', {
    size: 200,
    sort: 'name',
    enabled: spec.kind === 'project',
  });
  useEffect(() => {
    if (!spec.id && spec.kind === 'milestone' && sourceTask.data?.data) {
      if (!form.getFieldState('project_id').isDirty)
        form.setValue('project_id', String(sourceTask.data.data.project_id));
      if (!form.getFieldState('task_id').isDirty)
        form.setValue('task_id', String(sourceTask.data.data.id));
    }
  }, [sourceTask.data, spec.kind, spec.id, form]);
  const action = spec.id ? 'update' : 'create';
  const evidenceWritable = can({ resource: 'spm_work_evidence_files', action: 'create' });
  const completedTask = spec.kind === 'task' && (record.data?.data as Task | undefined)?.task_status === 'completed';
  function linkDateField(name: string, value: unknown) {
    if (!projectKind && spec.kind !== 'task') return;
    const changes = linkedActualDateFields(projectKind ? 'project' : 'task', { ...form.getValues(), [name]:value }, name, today(), completedTask);
    for (const [field, next] of Object.entries(changes)) form.setValue(field, next, { shouldDirty:true });
  }
  function protectTaskField(name: string, content: ReactNode) {
    if (
      spec.kind === 'task' &&
      spec.id &&
      !isTaskCollaboratorField(name)
    )
      return (
        <CanAccess key={name} resource={R.projects} action="update" id={projectId || undefined}>
          {content}
        </CanAccess>
      );
    return content;
  }
  function input(
    name: string,
    label: string,
    options: {
      type?: string;
      required?: boolean;
      wide?: boolean;
      placeholder?: string;
      max?: string;
      min?: number;
      step?: string;
    } = {}
  ) {
    const { type = 'text', required, wide, placeholder, max, min, step } = options;
    return protectTaskField(
      name,
      <AclField key={name} resource={spec.resource} action={action} field={name}>
        <Field label={label} required={required} wide={wide}>
          {type === 'textarea' ? (
            <textarea
              {...form.register(name, { required: required ? '请填写' + label : false })}
              placeholder={placeholder}
              rows={3}
            />
          ) : (
            <input
              {...form.register(name, { required: required ? '请填写' + label : false, onChange:event => linkDateField(name,event.target.value) })}
              type={type}
              placeholder={placeholder}
              max={max}
              min={min}
              step={step}
            />
          )}
        </Field>
      </AclField>
    );
  }
  function select(
    name: string,
    label: string,
    options: Record<string, string>,
    required = false,
    onChange?: () => void
  ) {
    return protectTaskField(
      name,
      <AclField resource={spec.resource} action={action} field={name} key={name}>
        <Field label={label} required={required}>
          <SearchSelect
            {...form.register(name, { required: required ? '请选择' + label : false, onChange:event => { onChange?.(); linkDateField(name,event.target.value); } })}
            value={String(form.watch(name) ?? '')}
          >
            <option value="">请选择{label}</option>
            {Object.entries(options).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </SearchSelect>
        </Field>
      </AclField>
    );
  }
  function fileField(name: string, label: string, collection: string) {
    const files = normalizeFileFieldValue(form.watch(name) as NocoBaseFileRecord[] | null);
    return protectTaskField(
      name,
      <AclField resource={spec.resource} action={action} field={name} key={name}>
        <Field label={label} wide>
          {evidenceWritable ? (
            <FileUploadField
              descriptor={evidenceDescriptor(collection, name)}
              value={files}
              onChange={(value) => form.setValue(name, normalizeFileFieldValue(value), { shouldDirty: true })}
              maxFiles={10}
              showRemoveTooltip={false}
              messages={{ chooseFiles: '上传文件', dragInactive: '拖放文件到此处，或点击选择' }}
            />
          ) : (
            <span className="form-help" role="status">
              {'暂时无法上传，请检查附件权限和服务状态。'}
              {files.length > 0 && ` 已有 ${files.length} 个附件，可在详情中查看。`}
            </span>
          )}
        </Field>
      </AclField>
    );
  }
  function person(name: string, label: string) {
    const taskAssignment = spec.kind === 'task' && ['task_owner_id','deputy_owner_id'].includes(name);
    const task = taskAssignment ? record.data?.data as Task | undefined : undefined;
    const existing = name === 'task_owner_id' ? task?.task_owner : task?.deputy_owner;
    return protectTaskField(
      name,
      <AclField resource={spec.resource} action={action} field={name}>
        <Field label={label}>
          <PersonSelect
            label={label}
            value={form.watch(name) as string | number | null}
            rosterOnly={name !== 'employee_id'}
            excludeId={taskAssignment ? form.watch(name === 'task_owner_id' ? 'deputy_owner_id' : 'task_owner_id') as string | number | null : undefined}
            currentName={existing?.nickname || existing?.username}
            required={taskAssignment && name === 'task_owner_id' && (!spec.id || Boolean(dirtyFields[name]))}
            onChange={(value) => form.setValue(name, value, { shouldDirty: true })}
          />
        </Field>
      </AclField>
    );
  }
  async function submit(values: Values) {
    const allowed = (field: string) => can({ resource: spec.resource, action, id: spec.id, field });
    const alreadyCreatedTask = spec.kind === 'task' && !spec.id && createdTaskId.current !== undefined;
    const isCreate = !spec.id && !alreadyCreatedTask;
    let payload: Values = {};
    if (spec.kind === 'member' && !values.employee_id) {
      form.setError('root', { message: '请选择项目成员' });
      return;
    }
    if (projectKind && !evidenceWritable && dirtyFields.completion_evidence) {
      form.setError('root', { message: '附件写入暂不可用，请刷新后检查附件再保存。' });
      return;
    }
    if (spec.kind === 'task' || spec.kind === 'milestone') {
      if (completedTask && dirtyFields.completed_date && !values.completed_date) {
        form.setError('root', {message:'已完成任务可以修正实际结束日期，但不能清空结束日期。'});
        return;
      }
      if (!evidenceWritable && evidenceFields.some((name) => dirtyFields[name])) {
        form.setError('root', { message: '附件写入暂不可用，请刷新后检查附件再保存。' });
        return;
      }
      payload = buildTaskPayload({
        kind: spec.kind, values, dirtyFields, isCreate, allowed,
        canManage: !spec.id || spec.kind !== 'task' ||
          Boolean(projectId && can({ resource: R.projects, action: 'update', id: projectId })),
      });
      const message = taskDateError(spec.kind, values, payload);
      if (message) {
        form.setError('root', { message });
        return;
      }
      if (!Object.keys(payload).length && !(spec.kind === 'task' && pendingMilestoneDrafts.length)) {
        form.setError('root', { message: '没有可保存的更改。' });
        return;
      }
    } else if (projectKind) {
      if (
        (!spec.id || dirtyFields.start_date || dirtyFields.planned_end_date) &&
        !validDates(String(values.start_date || ''), String(values.planned_end_date || ''))
      ) {
        form.setError('root', { message: '结束日期应不早于开始日期' });
        return;
      }
      if ((!spec.id || dirtyFields.actual_start_date || dirtyFields.actual_end_date) &&
        !validDates(String(values.actual_start_date || ''), String(values.actual_end_date || ''))) {
        form.setError('root', { message: '实际结束日期应不早于实际开始日期' });
        return;
      }
      const projectDirty = spec.kind === 'acceptance'
        ? {
            ...dirtyFields,
            project_status: true,
            project_progress: true,
            actual_start_date: true,
            actual_end_date: true,
          }
        : dirtyFields;
      payload = buildProjectPayload({
        values, dirtyFields: projectDirty, isCreate: !spec.id,
        allowed,
      });
      const original = spec.id ? (record.data?.data as Project | undefined) : undefined;
      const nextStatus = payload.project_status ?? original?.project_status;
      const nextEnd = 'actual_end_date' in payload ? payload.actual_end_date : original?.actual_end_date;
      const evidence = (
        'completion_evidence' in payload
          ? (payload.completion_evidence as NocoBaseFileRecord[] | null)
          : normalizeFileFieldValue(original?.completion_evidence || [])
      ) || [];
      if (nextStatus === 'completed' && (!nextEnd || !evidence.some((file) => Boolean(file?.id)))) {
        form.setError('root', {
          message: '将项目设为已完成时，必须填写实际结束日期并上传至少一项完成佐证。',
        });
        return;
      }
    } else {
      const fields = spec.kind === 'acceptance'
        ? ['actual_end_date']
        : ['project_id', 'employee_id', 'project_role', 'role_type', 'join_date', 'remark'];
      for (const field of fields) {
        if (!allowed(field) || (field === 'role_type' && !canSetMemberRole) || (spec.id && !dirtyFields[field])) continue;
        const value = values[field];
        payload[field] = typeof value === 'string' ? value.trim() || null : value ?? null;
      }
    }
    try {
      const preparedMilestones: { key: string; payload: Values }[] = [];
      if (spec.kind === 'task') {
        for (const [index, draft] of pendingMilestoneDrafts.entries()) {
          if (createdDraftKeys.current.has(draft.key)) continue;
          const raw: Values = {
            project_id: projectId,
            task_id: 0,
            milestone_name: draft.milestone_name.trim(),
            status: draft.status || 'planned',
            milestone_benefit: draft.milestone_benefit.trim(),
            owner_id: draft.owner_id ?? null,
            planned_start_date: draft.planned_start_date || null,
            planned_finish_date: draft.planned_finish_date || null,
            actual_start_date: draft.actual_start_date || null,
            actual_finish_date: draft.actual_finish_date || null,
            completion_evidence: draft.completion_evidence,
          };
          if (!draft.milestone_name.trim()) throw new Error(`第 ${index + 1} 个里程碑缺少名称。`);
          const draftDirty = Object.fromEntries(
            Object.entries(raw)
              .filter(([key, value]) =>
                value !== null &&
                value !== '' &&
                !(key === 'completion_evidence' && Array.isArray(value) && !value.length)
              )
              .map(([key]) => [key, true])
          );
          const milestonePayload = buildTaskPayload({
            kind: 'milestone',
            values: raw,
            dirtyFields: draftDirty,
            isCreate: true,
            allowed: (field) => can({ resource: R.milestones, action: 'create', field }),
            canManage: true,
          });
          if (!milestonePayload.milestone_name) throw new Error(`第 ${index + 1} 个里程碑缺少名称。`);
          const dateError = taskDateError('milestone', raw, milestonePayload);
          if (dateError) throw new Error(`第 ${index + 1} 个里程碑：${dateError}`);
          preparedMilestones.push({ key: draft.key, payload: milestonePayload });
        }
      }
      let taskId: Id | undefined = spec.id ?? createdTaskId.current;
      if (spec.kind === 'task') {
        if (isCreate) {
          const result = await write.mutateAsync({ values: payload });
          const created = result as unknown as { data?: Task } & Partial<Task>;
          taskId = created.data?.id ?? created.id;
          if (taskId === undefined) throw new Error('任务已保存，但未收到任务编号，请刷新后继续。');
          createdTaskId.current = taskId;
        } else if (Object.keys(payload).length) {
          if (!workflowReason.trim()) throw new Error('请填写变更原因，任务变更需提交审批后才生效。');
          if ('progress_evidence' in payload) throw new Error('进度佐证附件目前不能通过审批变更，请先提交字段变更或在记录中单独处理。');
          const evidenceIds = Array.isArray(payload.completion_evidence)
            ? (payload.completion_evidence as NocoBaseFileRecord[]).map((file) => String(file.id ?? '')).filter(Boolean)
            : [];
          const changes = Object.fromEntries(Object.entries(payload).filter(([key]) => key !== 'completion_evidence' && key !== 'progress_evidence'));
          if (!Object.keys(changes).length && !evidenceIds.length) throw new Error('没有可提交的变更。');
          setWorkflowBusy(true);
          await workflowApi.taskSubmit({ taskId, reason: workflowReason.trim(), changes, completionEvidenceIds: evidenceIds });
          setWorkflowBusy(false);
        }
        if (taskId !== undefined) {
          for (const item of preparedMilestones) {
            item.payload.task_id = taskId;
            await milestoneWrite.mutateAsync({ values: item.payload });
            createdDraftKeys.current.add(item.key);
          }
        }
      } else {
        if (spec.kind === 'project' && !spec.id) {
          setWorkflowBusy(true);
          await workflowApi.projectCreate({ values: payload });
          setWorkflowBusy(false);
        } else if (spec.kind === 'milestone' && spec.id) {
          const original = record.data?.data as Milestone | undefined;
          const ownerDirect = Boolean(original && me && String(original.owner_id) === me);
          if (ownerDirect) {
            await write.mutateAsync({ id: spec.id, values: payload });
          } else {
            if (!workflowReason.trim()) throw new Error('请填写修改原因，里程碑修改申请需负责人审批后才生效。');
            if ('progress_evidence' in payload || 'completion_evidence' in payload) throw new Error('里程碑佐证附件变更需由负责人直接编辑，其余字段可提交审批。');
            setWorkflowBusy(true);
            await workflowApi.milestoneSubmit({ milestoneId: spec.id, reason: workflowReason.trim(), changes: payload });
            setWorkflowBusy(false);
          }
        } else {
          await write.mutateAsync({ id: spec.id, values: payload });
        }
      }
      form.reset(values);
      setWarnWhen(false);
      onSaved(spec.kind === 'task' && !spec.id ? taskId : undefined);
    } catch (e) {
      setWorkflowBusy(false);
      form.setError('root', { message: messageOf(e) });
    }
  }
  const errors = Object.values(form.formState.errors)
    .map((e) => e?.message)
    .filter(Boolean);
  const projectField = (
    <AclField resource={spec.resource} action={spec.id ? 'get' : 'create'} field="project_id">
      <Field label="所属项目">
        <input readOnly value={taskProject.data?.data?.project_name || (taskProject.isLoading ? '加载中…' : '无法读取项目')} />
      </Field>
    </AclField>
  );
  return (
    <State
      loading={Boolean(spec.id && (record.isLoading || hydrated !== spec.id))}
      error={record.error}
      retry={() => record.refetch()}
    >
      <form className="editor-form" onSubmit={form.handleSubmit(submit)}>
        <div className="editor-body">
          <div className="editor-sections">
            {spec.kind === 'project' && (
              <>
                <FormSection title="项目信息" columns={3}>
                  {input('project_name', '项目名称', {
                    required: true,
                    wide: true,
                    placeholder: '例如：定位夹具首件试制',
                  })}
                  {select(
                    'projectTypeId',
                    '项目类型',
                    Object.fromEntries((types.data?.data || []).map((x) => [String(x.id), x.name])),
                    !spec.id
                  )}
                  {select('process_code', '制程', processOptions, true)}
                  {select('region_code', '区域', regionOptions, !spec.id)}
                  {input('project_source', '项目来源')}
                  {input('budget_amount', '预算金额', { type: 'number', min: 0, step: '0.01' })}
                  <Field label="项目PM">
                    <input
                      readOnly
                      value={
                        (record.data?.data as Project | undefined)?.project_owner?.nickname ||
                        (record.data?.data as Project | undefined)?.project_owner?.username ||
                        (spec.id ? '待安排' : '由派发管理分配')
                      }
                    />
                  </Field>
                  <Field label="项目PM_副手">
                    <input readOnly value={(record.data?.data as Project | undefined)?.project_deputy_owner?.nickname || (record.data?.data as Project | undefined)?.project_deputy_owner?.username || '待安排'} />
                  </Field>
                </FormSection>
                <FormSection title="状态与进度" columns={4}>
                  {select(
                    'project_status',
                    '项目状态',
                    taskStates,
                    true
                  )}
                  {select('priority_level', '重要紧急程度', projectPriorities, true)}
                  {input('project_progress', '项目当前进度（%）', {
                    type: 'number',
                    min: 0,
                    max: '100',
                    step: '1',
                  })}
                  <AclField resource={spec.resource} action={action} field="archived">
                    <Field label="已归档">
                      <input type="checkbox" {...form.register('archived')} />
                    </Field>
                  </AclField>
                </FormSection>
                <FormSection title="交付计划" columns={4}>
                  {input('start_date', '计划开始日期', { type: 'date' })}
                  {input('planned_end_date', '计划结束日期', { type: 'date' })}
                  {input('actual_start_date', '实际开始日期', { type: 'date', max:today() })}
                  {input('actual_end_date', '实际结束日期', { type: 'date', max:today() })}
                  <p className="form-help wide">进行中自动补开始日期，已完成自动补结束日期。手动填写实际日期会联动项目状态。</p>
                </FormSection>
                <FormSection title="内容与验收">
                  {input('project_background', '项目背景', { type: 'textarea' })}
                  {input('project_objective', '项目目标', { type: 'textarea' })}
                  {input('project_benefit', '项目收益', { type: 'textarea' })}
                  {input('sample_criteria', '验收标准', { type: 'textarea' })}
                </FormSection>
                <FormSection title="完成依据">
                  <p className="form-help wide">
                    将项目设为已完成时自动补实际结束日期，须上传至少一项完成佐证。
                  </p>
                  {fileField('completion_evidence', '完成佐证附件', R.projects)}
                </FormSection>
              </>
            )}
            {spec.kind === 'acceptance' && (
              <FormSection title="验收信息">
                <p className="form-help wide">
                    实际日期已自动补齐，可按真实发生日期调整；上传至少一项完成佐证后确认验收。
                </p>
                {input('actual_start_date', '实际开始日期', {type:'date',max:today()})}
                {input('actual_end_date', '实际结束日期', {
                  type: 'date',
                  required: true,
                  max: today(),
                  wide: true,
                })}
                {fileField('completion_evidence', '完成佐证附件', R.projects)}
              </FormSection>
            )}
            {spec.kind === 'task' && (
              <>
                <FormSection title="任务基本信息">
                  {input('task_name', '任务名称', { wide: true, required: true })}
                  {spec.id || params.projectId ? projectField :
                    select(
                      'project_id',
                      '所属项目',
                      Object.fromEntries((projects.data?.data || []).map((p) => [String(p.id), p.project_name])),
                      true,
                      () => {
                        form.setValue('task_owner_id', null, { shouldDirty: true });
                        form.setValue('deputy_owner_id', null, { shouldDirty: true });
                      }
                    )}
                  {select('process_code', '制程', processOptions, true)}
                  {select('region_code', '区域', regionOptions, true)}
                  {select('task_status', '任务状态', completedTask ? {completed:taskStates.completed} : taskStates, true)}
                  {select('priority_level', '重要紧急程度', priorities, true)}
                </FormSection>
                <FormSection title="人员分工" columns={2}>
                  {person('task_owner_id', '任务负责人')}
                  {person('deputy_owner_id', '任务负责人_副手')}
                </FormSection>
                <FormSection title="执行计划" columns={4}>
                  {input('start_date', '计划开始时间', { type: 'date' })}
                  {input('due_date', '计划完成日期', { type: 'date' })}
                  {input('actual_start_date', '实际开始日期', { type: 'date', max: today() })}
                  {input('completed_date', '实际完成日期', { type: 'date', max: today() })}
                  <p className="form-help wide">状态与实际日期自动联动，日期可按真实发生情况修正；任务字段在审批通过后生效。</p>
                </FormSection>
                <FormSection title="任务佐证" columns={1}>
                  <p className="form-help wide">
                    首次申请完成任务时自动补实际完成日期，须上传至少一项完成佐证；实际日期和佐证随审批通过后生效。
                  </p>
                  {fileField('completion_evidence', '完成佐证附件', R.tasks)}
                  {fileField('progress_evidence', '进度佐证附件', R.tasks)}
                </FormSection>
                <FormSection title="任务内容">
                  {input('description_text', '任务背景', { type: 'textarea' })}
                  {input('task_benefit', '任务收益', { type: 'textarea' })}
                  {input('sample_blocker', '任务卡点', { type: 'textarea', wide: true })}
                </FormSection>
                <FormSection title="里程碑填报" columns={1}>
                  <p className="form-help wide">里程碑默认归属于当前任务；保存时会先保存任务，再提交新填写的里程碑。</p>
                  {existingMilestones.length > 0 && (
                    <div className="wide grid gap-2">
                      {existingMilestones.map((milestone) => (
                        <div
                          key={milestone.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 p-3"
                        >
                          <span className="min-w-0 wrap-anywhere">
                            <strong>{milestone.milestone_name}</strong>
                            <span className="form-help block line-clamp-2">
                              {milestoneStates[milestone.status as keyof typeof milestoneStates] || '—'}
                              {milestone.milestone_benefit ? ` · ${milestone.milestone_benefit}` : ''}
                            </span>
                          </span>
                          <CanAccess resource={R.milestones} action="update" id={milestone.id}>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={'编辑已有里程碑 ' + milestone.milestone_name}
                              onClick={() => open('milestone/' + milestone.id)}
                            >
                              编辑
                            </Button>
                          </CanAccess>
                        </div>
                      ))}
                    </div>
                  )}
                  {milestoneDrafts.map((draft, index) => (
                    <div key={draft.key} className="wide milestone-draft-card">
                      <div className="milestone-draft-head">
                        <strong>新里程碑 {index + 1}</strong>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={'移除新里程碑 ' + (index + 1)}
                          onClick={() => setMilestoneDrafts((rows) => rows.filter((row) => row.key !== draft.key))}
                        >
                          移除
                        </Button>
                      </div>
                      <div className="form-grid milestone-draft-grid">
                        <Field label={`里程碑 ${index + 1} 名称`} required wide>
                          <input
                            value={draft.milestone_name}
                            placeholder="例如：样机装配完成"
                            onChange={(e) => updateMilestoneDraft(draft.key, 'milestone_name', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 节点状态`}>
                          <SearchSelect
                            value={draft.status}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'status', e.target.value)}
                          >
                            {Object.entries(milestoneStates).map(([key, label]) => (
                              <option key={key} value={key}>{label}</option>
                            ))}
                          </SearchSelect>
                        </Field>
                        <Field label={`里程碑 ${index + 1} 责任人`}>
                          <PersonSelect
                            label={`里程碑 ${index + 1} 责任人`}
                            value={draft.owner_id}
                            onChange={(value) => updateMilestoneDraft(draft.key, 'owner_id', value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 计划开始时间`}>
                          <input
                            type="date"
                            value={draft.planned_start_date}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'planned_start_date', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 计划完成日期`}>
                          <input
                            type="date"
                            value={draft.planned_finish_date}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'planned_finish_date', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 实际开始日期`}>
                          <input
                            type="date"
                            max={today()}
                            value={draft.actual_start_date}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'actual_start_date', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 实际完成日期`}>
                          <input
                            type="date"
                            max={today()}
                            value={draft.actual_finish_date}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'actual_finish_date', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 里程碑收益`} wide>
                          <textarea
                            rows={2}
                            value={draft.milestone_benefit}
                            onChange={(e) => updateMilestoneDraft(draft.key, 'milestone_benefit', e.target.value)}
                          />
                        </Field>
                        <Field label={`里程碑 ${index + 1} 完成佐证附件`} wide>
                          {evidenceWritable ? (
                            <FileUploadField
                              descriptor={evidenceDescriptor(R.milestones, 'completion_evidence')}
                              value={draft.completion_evidence}
                              onChange={(value) =>
                                updateMilestoneDraft(
                                  draft.key,
                                  'completion_evidence',
                                  normalizeFileFieldValue(value)
                                )
                              }
                              maxFiles={10}
                              showRemoveTooltip={false}
                              messages={{ chooseFiles: '上传文件', dragInactive: '拖放文件到此处，或点击选择' }}
                            />
                          ) : (
                            <span className="form-help" role="status">
                              {'暂时无法上传，请检查附件权限和服务状态；可先保存里程碑，再在详情中补充。'}
                            </span>
                          )}
                        </Field>
                      </div>
                    </div>
                  ))}
                  {canCreateMilestone && (
                    <div className="wide">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setMilestoneDrafts((rows) => [...rows, newMilestoneDraft()])}
                      >
                        + 添加里程碑
                      </Button>
                    </div>
                  )}
                </FormSection>
              </>
            )}
            {spec.kind === 'milestone' && (
              <>
                <FormSection title="里程碑基本信息">
                  {input('milestone_name', '里程碑名称', { required: true, wide: true })}
                  {select('status', '节点状态', milestoneStates, true)}
                  {person('owner_id', '责任人')}
                </FormSection>
                <FormSection title="计划与实际时间">
                  {input('planned_start_date', '计划开始时间', { type: 'date' })}
                  {input('planned_finish_date', '计划完成日期', { type: 'date' })}
                  {input('actual_start_date', '实际开始日期', { type: 'date', max: today() })}
                  {input('actual_finish_date', '实际完成日期', { type: 'date', max: today() })}
                </FormSection>
                <FormSection title="收益与完成佐证">
                  {input('milestone_benefit', '里程碑收益', { wide: true, type: 'textarea' })}
                  {fileField('completion_evidence', '完成佐证附件', R.milestones)}
                </FormSection>
              </>
            )}
            {spec.kind === 'member' && (
              <FormSection title="成员信息">
                {person('employee_id', '项目成员')}
                {canSetMemberRole ? select(
                  'role_type',
                  '项目角色',
                  { manager: '项目经理', member: '项目成员', viewer: '观察者（只读）' },
                  true
                ) : <Field label="项目角色"><span>项目成员</span></Field>}
                {input('project_role', '项目职责', {
                  placeholder: '例如：工艺评审、打印执行、尺寸复测',
                })}
                {input('join_date', '加入日期', { type: 'date' })}
                {input('remark', '分工说明', { type: 'textarea', wide: true })}
              </FormSection>
            )}
          </div>
          {((spec.kind === 'task' && Boolean(spec.id)) ||
            (spec.kind === 'project' && !spec.id) ||
            (spec.kind === 'milestone' && Boolean(spec.id) && String((record.data?.data as Milestone | undefined)?.owner_id || '') !== me)) && (
            <Field label={spec.kind === 'project' ? '立项说明' : spec.kind === 'task' ? '变更 / 结束原因' : '修改原因'} wide>
              <textarea
                aria-label="流程说明"
                rows={2}
                maxLength={2000}
                placeholder={spec.kind === 'task' ? '必填。提交后进入审批，审批通过前任务保持原值。' : spec.kind === 'milestone' ? '必填。提交给里程碑负责人审批。' : '选填。经理立项后直接生效并通知项目负责人。'}
                value={workflowReason}
                onChange={(event) => setWorkflowReason(event.target.value)}
              />
              <span className="form-help">
                {spec.kind === 'task' ? '负责人/副手提交；双资深会签后由项目负责人终审。填写完成日期时须至少上传一个完成佐证。' : spec.kind === 'milestone' ? '负责人本人编辑直接生效；其他人员提交修改申请，审批通过后生效。' : '仅有效人员权限中的经理可以直接立项。'}
              </span>
            </Field>
          )}
          {errors.length > 0 && (
            <div className="form-error" role="alert">
              {errors.map((e, i) => (
                <p key={i}>{String(e)}</p>
              ))}
            </div>
          )}
        </div>
        <RouteDrawerFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={() => close()}>
            取消
          </Button>
          <Button type="submit" disabled={write.isPending || workflowBusy}>
            {write.isPending || workflowBusy ? '正在处理…' : spec.kind === 'acceptance' ? '确认完成' : spec.kind === 'task' && spec.id ? '提交变更申请' : spec.kind === 'milestone' && spec.id ? '保存 / 提交' : spec.kind === 'project' && !spec.id ? '提交立项' : '保存'}
          </Button>
        </RouteDrawerFooter>
      </form>
    </State>
  );
}
