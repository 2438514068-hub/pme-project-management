import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useWarnAboutChange } from '@refinedev/core';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import { AclField } from '@/extensions/nocobase-acl';
import { RouteDrawerFooter } from '@/extensions/nocobase-route-surfaces';
import { useRecord, useRecords, useWrite } from '../data';
import { R, today, messageOf, type Project } from '../domain';
import { FormSection, Field, State, Button } from '../ui';
import { useContributionAccess } from './contribution-access';
import { S, eq, type Entity } from './types';
import { SearchSelect } from '../SearchSelect';

const fields = [
  ['target_value', '本项目贡献目标', 'textarea'],
  ['actual_value', '实际达成说明', 'textarea'],
  ['achievement', '独立达成率（%）', 'number'],
  ['weight', '贡献权重（%）', 'number'],
  ['agreement_note', '人工确认说明', 'textarea'],
  ['report_date', '填报日期', 'date'],
] as const;
type Values = Record<(typeof fields)[number][0] | 'kpiId', string>;

export function ContributionForm({ projectId, id, saved }: {
  projectId: string;
  id?: string;
  saved: () => void;
}) {
  const project = useRecord<Project>(R.projects, projectId);
  const p = project.data?.data;
  const access = useContributionAccess(p);
  const record = useRecord<Entity>(S.links, id, ['kpi']);
  const existing = record.data?.data;
  const create = !id && access.allowed;
  const canMaintain = id ? access.canEdit(existing) : access.allowed;
  const linked = useRecords<Entity>(S.links, {
    enabled: create, allPages: true, scope: 'record', fields: ['id', 'kpiId'],
    filters: [eq('project_id', projectId)],
  });
  const kpis = useRecords<Entity>(S.kpis, {
    enabled: create && access.allowed, allPages: true, scope: 'record', sort: '-year',
    filters: access.admin ? [] : [eq('ownerId', access.uid)],
  });
  const used = new Set(linked.data?.data.map((l) => String(l.kpiId)));
  const options = (kpis.data?.data || []).filter((k) => !used.has(String(k.id)));
  const write = useWrite(S.links);
  const can = useAclEvaluator();
  const action = id ? 'update' : 'create';
  const { setWarnWhen } = useWarnAboutChange();
  const form = useForm<Values>({ defaultValues: { report_date: today() } });
  const { dirtyFields, isDirty, errors } = form.formState;
  const [initialized, setInitialized] = useState(!id);
  useEffect(() => {
    if (initialized || !existing) return;
    const values = { kpiId: String(existing.kpiId) } as Values;
    for (const [key] of fields) values[key] = String(existing[key] ?? '');
    form.reset(values);
    setInitialized(true);
  }, [existing, initialized, form]);
  useEffect(() => {
    setWarnWhen(isDirty);
    return () => setWarnWhen(false);
  }, [isDirty, setWarnWhen]);
  const mismatch = id && String(existing?.project_id) !== projectId;
  async function submit(values: Values) {
    if (!p || !canMaintain || mismatch || !initialized) return;
    const payload: Record<string, unknown> = {};
    if (!id) {
      if (!options.some((k) => String(k.id) === values.kpiId)) {
        form.setError('root', { message: '请选择本人负责且尚未关联的 KPI。' });
        return;
      }
      Object.assign(payload, { project_id: p.id, kpiId: values.kpiId });
    }
    for (const [key, , type] of fields) {
      if ((id && !dirtyFields[key]) || !can({ resource: S.links, action, field: key, id })) continue;
      const value = values[key]?.trim();
      payload[key] = !value ? null : type === 'number' ? Number(value) : value;
    }
    try {
      await write.mutateAsync({ id, values: payload });
      form.reset(values);
      setWarnWhen(false);
      saved();
    } catch (e) {
      form.setError('root', { message: messageOf(e) });
    }
  }
  const loading = project.isLoading || record.isLoading || linked.isLoading || kpis.isLoading || (!access.ready && !access.error);
  const error = project.error || record.error || linked.error || kpis.error || (access.error ? new Error(access.error) : undefined);
  return (
    <State loading={loading} error={error} retry={() => {
      void project.refetch();
      if (id) void record.refetch();
      if (create) { void linked.refetch(); void kpis.refetch(); }
    }}>
      {mismatch ? <p role="alert">贡献不存在或不属于当前项目。</p> : !canMaintain ? (
        <p role="alert">项目 KPI 贡献由 KPI 负责人填报，管理员可代为维护。</p>
      ) : (
        <form className="editor-form" onSubmit={form.handleSubmit(submit)}>
          <div className="editor-body">
            <p className="form-help">执行项目：{p?.project_name}。每项贡献独立填报，不随任务进度变化。</p>
            <FormSection title="KPI 贡献信息">
              {id ? <p className="wide">关联 KPI：{existing?.kpi?.title || existing?.kpiId}</p> : (
                <AclField resource={S.links} action="create" field="kpiId">
                  <Field label="关联 KPI" required>
                    <SearchSelect aria-label="关联 KPI" {...form.register('kpiId', { required: true })}>
                      <option value="">请选择 KPI</option>
                      {options.map((k) => <option key={k.id} value={k.id}>{k.year} · {k.title}</option>)}
                    </SearchSelect>
                  </Field>
                </AclField>
              )}
              {fields.map(([key, label, type]) => (
                <AclField key={key} resource={S.links} action={action} field={key}>
                  <Field label={label} wide={type === 'textarea'}>
                    {type === 'textarea' ? <textarea aria-label={label} rows={3} {...form.register(key)} /> :
                      <input aria-label={label} type={type} {...(type === 'number' ? { min: 0, max: key === 'weight' ? 100 : 10000, step: 'any' } : {})} {...form.register(key)} />}
                  </Field>
                </AclField>
              ))}
            </FormSection>
            {!id && !options.length && <p className="form-help">没有可新增关联的本人负责 KPI。</p>}
            {(errors.root || errors.kpiId) && <p role="alert">{errors.root?.message || '请选择 KPI。'}</p>}
          </div>
          <RouteDrawerFooter>
            <Button type="submit" disabled={write.isPending || (id ? !isDirty : !options.length)}>
              {write.isPending ? '正在保存…' : '保存'}
            </Button>
          </RouteDrawerFooter>
        </form>
      )}
    </State>
  );
}
