import { ContributionForm } from './ContributionForm';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { useWarnAboutChange } from '@refinedev/core';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import { resolveRouteSurfaceCloseTo } from '@nocobase/portal-sdk/routing';
import {
  RouteDrawer,
  RouteDrawerFooter,
  useRefineUnsavedChangesGuard,
} from '@/extensions/nocobase-route-surfaces';
import { AclField } from '@/extensions/nocobase-acl';
import { useRecord, useRecords, useWrite } from '../data';
import { useGetIdentity } from '@refinedev/core';
import { PersonSelect } from '../PersonSelect';
import { Field, FormSection, State, Button, CanAccess } from '../ui';
import { safeReturn, today, messageOf } from '../domain';
import { S, eq } from './types';
import type { Entity } from './types';
import { SearchSelect } from '../SearchSelect';
type V = Record<string, string | number | boolean | null>;
type F = {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: Record<string, string>;
  max?: number;
};
const stateOptions = {
  planned: '未开始',
  in_progress: '进行中',
  completed: '已完成',
  paused: '已暂停',
};
const actual: F[] = [
  { name: 'actual_value', label: '实际达成', type: 'textarea' },
  {
    name: 'achievement',
    label: '人工确认达成率（%）',
    type: 'number',
    max: 10000,
  },
  { name: 'agreement_note', label: '人工确认说明', type: 'textarea' },
  { name: 'report_date', label: '填报日期', type: 'date' },
];
const schedule: F[] = [
  { name: 'ownerId', label: '负责人', type: 'person' },
  { name: 'order_no', label: 'WBS顺序', type: 'number', max: 99999 },
  { name: 'start_date', label: '计划开始', type: 'date' },
  { name: 'due_date', label: '计划完成', type: 'date' },
  { name: 'status', label: '状态', options: stateOptions, required: true },
  { name: 'progress', label: '人工进度（%）', type: 'number', max: 100 },
  { name: 'description', label: '说明', type: 'textarea' },
];
export default function SystemEditor() {
  const loc = useLocation();
  return <Surface key={loc.pathname} />;
}
function Surface() {
  const loc = useLocation(),
    params = useParams(),
    navigate = useNavigate(),
    guard = useRefineUnsavedChangesGuard();
  const kind = params.systemKind || (loc.pathname.includes('/report') ? 'report' : 'kpi'),
    id = params.entityId || (['report', 'kpi'].includes(kind) ? params.kpiId : undefined);
  const resource = (
    {
      contribution: S.links,
      kpi: S.kpis,
      report: S.kpis,
      stage: S.stages,
      package: S.packages,
      delivery: S.deliveries,
      risk: S.risks,
      review: S.risks,
      link: S.links,
    } as Record<string, string>
  )[kind];
  const title = (
    {
      contribution: 'KPI独立贡献',
      kpi: 'KPI计划',
      report: 'KPI实际填报',
      stage: '项目阶段',
      package: '工作包',
      delivery: '交付物',
      risk: '风险登记',
      review: '主管查看记录',
      link: 'KPI独立贡献',
    } as Record<string, string>
  )[kind];
  const fallback = params.projectId
    ? `/projects/${params.projectId}${loc.search}`
    : params.kpiId
    ? `/kpis/${params.kpiId}`
    : '/kpis';
  const closeTo = safeReturn(resolveRouteSurfaceCloseTo(loc.state, { pathname: fallback }), fallback);
  return (
    <>
      <RouteDrawer
        className="pme-form-drawer pme-form-drawer-wide"
        title={(id ? '编辑' : '新增') + title}
        closeLabel="关闭编辑"
        closeTo={closeTo}
        beforeClose={guard.beforeClose}
      >
        <CanAccess resource={resource} action={id ? 'update' : 'create'} id={id}>
          {kind === 'contribution' || kind === 'link' ? (
            <ContributionForm
              projectId={params.projectId!}
              id={id}
              saved={() => navigate(closeTo, { replace: true })}
            />
          ) : (
            <Form
              kind={kind}
              resource={resource}
              id={id}
              saved={() => navigate(closeTo, { replace: true })}
            />
          )}
        </CanAccess>
      </RouteDrawer>
      {guard.confirmation}
    </>
  );
}
function Form({
  kind,
  resource,
  id,
  saved,
}: {
  kind: string;
  resource: string;
  id?: string;
  saved: () => void;
}) {
  const params = useParams(),
    [search] = useSearchParams(),
    can = useAclEvaluator(),
    { setWarnWhen } = useWarnAboutChange();
  const record = useRecord<Entity>(resource, id),
    write = useWrite(resource);
  const form = useForm<V>({
      defaultValues: {
        project_id: params.projectId || null,
        stageId: search.get('stage') || null,
        workPackageId: search.get('package') || null,
        report_date: today(),
        year: new Date().getFullYear(),
        departmentLevel: 2,
        active: true,
        order_no: 1,
        status: kind === 'delivery' ? 'draft' : kind === 'risk' ? 'open' : 'planned',
        severity: 'medium',
        review_status: 'seen',
        progress: 0,
        achievement: 0,
        weight: 0,
      },
    }),
    [ready, setReady] = useState(!id);
  useEffect(() => {
    if (id && record.data?.data && !ready) {
      const v = { ...record.data.data } as V;
      if (kind === 'review') v.review_status = 'seen';
      form.reset(v);
      setReady(true);
    }
  }, [id, record.data, ready, form, kind]);
  useEffect(() => {
    setWarnWhen(form.formState.isDirty);
    return () => setWarnWhen(false);
  }, [form.formState.isDirty, setWarnWhen]);
  const identity = useGetIdentity<{ roles?: Array<{ name?: string }> }>();
  const admin = Boolean(identity.data?.roles?.some((role) => role.name === 'root' || role.name === 'admin'));
  const departments = useRecords<Entity>('departments', {
    size: 200,
    sort: 'title',
    enabled: kind === 'kpi',
  });
  const kpis = useRecords<Entity>(S.kpis, {
    size: 200,
    sort: 'title',
    enabled: kind === 'kpi',
    allPages: true,
  });
  const stages = useRecords<Entity>(S.stages, {
    size: 200,
    sort: 'order_no',
    filters: [eq('project_id', params.projectId || -1)],
    enabled: ['package', 'risk'].includes(kind),
  });
  const packs = useRecords<Entity>(S.packages, {
    size: 200,
    sort: 'order_no',
    filters: [eq('project_id', params.projectId || -1)],
    enabled: ['delivery', 'risk'].includes(kind),
  });
  const deliveries = useRecords<Entity>(S.deliveries, {
    size: 200,
    filters: [eq('project_id', params.projectId || -1)],
    enabled: kind === 'risk',
  });
  const opts = (rows: Entity[]) =>
    Object.fromEntries(rows.map((r) => [String(r.id), r.title || String(r.id)]));
  let fields: F[] = [];
  if (kind === 'kpi' && !admin) fields = actual;
  if (kind === 'kpi' && admin)
    fields = [
      { name: 'title', label: '指标名称', required: true },
      {
        name: 'year',
        label: '年度',
        type: 'number',
        required: true,
        max: 2200,
      },
      {
        name: 'departmentLevel',
        label: '部门级别',
        options: { 1: '一级部门', 2: '二级部门', 3: '三级部门' },
        required: true,
      },
      {
        name: 'departmentId',
        label: '归口部门',
        options: Object.fromEntries((departments.data?.data || []).map((d) => [d.id, d.title || String(d.id)])),
        required: true,
      },
      { name: 'ownerId', label: '指标负责人', type: 'person' },
      {
        name: 'parentKpiId',
        label: '上级指标',
        options: opts((kpis.data?.data || []).filter((k) => String(k.id) !== id)),
      },
      { name: 'metric_definition', label: '指标口径', type: 'textarea' },
      { name: 'target_value', label: '年度目标', type: 'textarea' },
      { name: 'expected_delivery', label: '预期交付', type: 'textarea' },
      { name: 'weight', label: '权重（%）', type: 'number', max: 100 },
    ];
  if (kind === 'report') fields = actual;
  if (['stage', 'package'].includes(kind))
    fields = [
      {
        name: 'title',
        label: kind === 'stage' ? '阶段名称' : '工作包名称',
        required: true,
      },
      ...(kind === 'package'
        ? [
            {
              name: 'stageId',
              label: '所属阶段',
              required: true,
              options: opts(stages.data?.data || []),
            },
          ]
        : []),
      ...schedule,
      ...(kind === 'package'
        ? [
            { name: 'expected_delivery', label: '交付要求', type: 'textarea' },
            {
              name: 'acceptance_criteria',
              label: '交付标准',
              type: 'textarea',
            },
          ]
        : []),
    ];
  if (kind === 'delivery')
    fields = [
      { name: 'title', label: '交付物名称', required: true },
      {
        name: 'workPackageId',
        label: '所属工作包',
        required: true,
        options: opts(packs.data?.data || []),
      },
      { name: 'description', label: '提交说明', type: 'textarea' },
      { name: 'external_url', label: '交付链接', type: 'url' },
      { name: 'submitted_date', label: '提交日期', type: 'date' },
      {
        name: 'status',
        label: '交付状态',
        required: true,
        options: { draft: '准备中', submitted: '已提交', completed: '已完成' },
      },
    ];
  if (kind === 'risk')
    fields = [
      { name: 'title', label: '风险标题', required: true },
      { name: 'description', label: '风险描述', type: 'textarea' },
      {
        name: 'severity',
        label: '影响程度',
        options: { low: '低', medium: '中', high: '高' },
      },
      { name: 'strategy', label: '应对策略', type: 'textarea' },
      { name: 'ownerId', label: '风险负责人', type: 'person' },
      { name: 'due_date', label: '应对截止', type: 'date' },
      {
        name: 'status',
        label: '处置状态',
        options: { open: '待处理', mitigating: '应对中', closed: '已关闭' },
      },
      {
        name: 'stageId',
        label: '关联阶段',
        options: opts(stages.data?.data || []),
      },
      {
        name: 'workPackageId',
        label: '关联工作包',
        options: opts(packs.data?.data || []),
      },
      {
        name: 'deliverableId',
        label: '关联交付物',
        options: opts(deliveries.data?.data || []),
      },
    ];
  if (kind === 'review')
    fields = [
      {
        name: 'review_status',
        label: '主管查看',
        options: { seen: '已查看', pending: '待查看' },
      },
      { name: 'review_note', label: '主管意见', type: 'textarea' },
    ];
  const fieldSections = [
    { title: kind === 'report' ? '填报信息' : '基本信息', fields: fields.filter(f => f.type !== 'textarea') },
    { title: kind === 'report' ? '达成情况与说明' : '详细内容', fields: fields.filter(f => f.type === 'textarea') },
  ].filter(section => section.fields.length > 0);
  const action = id ? 'update' : 'create';
  const { dirtyFields } = form.formState;
  async function submit(values: V) {
    const payload: V = {};
    for (const f of fields) {
      if (!can({ resource, action, id, field: f.name })) continue;
      if (id && !dirtyFields[f.name] && !(kind === 'review' && f.name === 'review_status'))
        continue;
      const v = values[f.name];
      payload[f.name] =
        f.type === 'number'
          ? v === '' || v == null
            ? null
            : Number(v)
          : typeof v === 'string'
          ? v.trim() || null
          : v ?? null;
    }
    if (!id && params.projectId) payload.project_id = params.projectId;
    try {
      await write.mutateAsync({ id, values: payload });
      form.reset(values);
      setWarnWhen(false);
      saved();
    } catch (e) {
      form.setError('root', { message: messageOf(e) });
    }
  }
  return (
    <State loading={!ready} error={record.error} retry={() => record.refetch()}>
      <form className="editor-form" onSubmit={form.handleSubmit(submit)}>
        <div className="editor-body">
          <div className="editor-sections">
            {kind === 'report' && (
              <p className="form-help wide">
                本项由 KPI 负责人填报、项目管理人工确认；不同 KPI 独立填报，项目或任务进度不会自动改写这里的数据。
              </p>
            )}
            {fieldSections.map(section => (
              <FormSection key={section.title} title={section.title}>
                {section.fields.map((f) => (
                  <AclField key={f.name} resource={resource} action={action} field={f.name}>
                    <Field label={f.label} wide={f.name === 'title' || (f.type === 'textarea' && section.fields.length === 1)} required={f.required}>
                      {f.type === 'person' ? (
                        <PersonSelect
                          id={'system-' + f.name}
                          label={f.label}
                          value={form.watch(f.name) as string}
                          onChange={(v) => form.setValue(f.name, v, { shouldDirty: true })}
                        />
                      ) : f.options ? (
                        <SearchSelect
                          aria-label={f.label}
                          value={String(form.watch(f.name) ?? '')}
                          {...form.register(f.name, { required: f.required })}
                        >
                          <option value="">请选择</option>
                          {Object.entries(f.options).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                      ))}
                    </SearchSelect>
                  ) : f.type === 'textarea' ? (
                    <textarea rows={4} {...form.register(f.name)} />
                  ) : (
                    <input
                      type={f.type || 'text'}
                      min={0}
                      max={f.max}
                      step={f.type === 'number' ? 'any' : undefined}
                      {...form.register(f.name, { required: f.required })}
                    />
                  )}
                </Field>
              </AclField>
                ))}
              </FormSection>
            ))}
          </div>
          {form.formState.errors.root && (
            <p role="alert" className="form-error">
              {form.formState.errors.root.message}
            </p>
          )}
          {Object.keys(form.formState.errors).some((k) => k !== 'root') && (
            <p role="alert" className="form-error">
              请填写必填项。
            </p>
          )}
        </div>
        <RouteDrawerFooter>
          <Button type="submit" disabled={write.isPending}>
            {write.isPending ? '正在保存…' : '保存'}
          </Button>
        </RouteDrawerFooter>
      </form>
    </State>
  );
}
