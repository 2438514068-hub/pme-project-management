import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { useGetIdentity } from '@refinedev/core';
import { useRouteSurfaceClose } from '@nocobase/portal-sdk/routing';
import { RouteDrawer, RouteDrawerFooter } from '@/extensions/nocobase-route-surfaces';
import { useRecords, useRecord, useWrite } from './data';
import { RQ, budgetNumber, nextRequestNo, type ProjectRequest, type ProjectType } from './w1';
import { messageOf } from './domain';
import { FormSection, Field, State, Button } from './ui';
import { PersonSelect } from './PersonSelect';
import { SearchSelect } from './SearchSelect';

interface Values {
  title: string;
  projectTypeId: string;
  departmentId: string;
  ownerId: string | number;
  planned_start_date: string;
  planned_end_date: string;
  budget_estimate: string;
  background: string;
  objective: string;
  scope: string;
  deliverable: string;
  benefit: string;
  risk_note: string;
  attachment_url: string;
}

const EMPTY: Values = {
  title: '',
  projectTypeId: '',
  departmentId: '',
  ownerId: '',
  planned_start_date: '',
  planned_end_date: '',
  budget_estimate: '',
  background: '',
  objective: '',
  scope: '',
  deliverable: '',
  benefit: '',
  risk_note: '',
  attachment_url: '',
};

function pick(r: ProjectRequest): Values {
  return {
    title: r.title || '',
    projectTypeId: r.projectTypeId ? String(r.projectTypeId) : '',
    departmentId: r.departmentId ? String(r.departmentId) : '',
    ownerId: r.ownerId || '',
    planned_start_date: r.planned_start_date || '',
    planned_end_date: r.planned_end_date || '',
    budget_estimate: r.budget_estimate ? String(r.budget_estimate) : '',
    background: r.background || '',
    objective: r.objective || '',
    scope: r.scope || '',
    deliverable: r.deliverable || '',
    benefit: r.benefit || '',
    risk_note: r.risk_note || '',
    attachment_url: r.attachment_url || '',
  };
}

export default function RequestEditor() {
  const location = useLocation();
  return <RequestEditorSurface key={location.pathname} />;
}

function RequestEditorSurface() {
  const location = useLocation();
  const { requestId } = useParams<{ requestId?: string }>();
  const isCreate = location.pathname.endsWith('/create');
  return (
    <RouteDrawer
      className="pme-form-drawer pme-form-drawer-wide"
      title={isCreate ? '新建立项申请' : '编辑立项申请'}
      closeLabel="关闭编辑"
      closeTo={requestId ? '/requests/' + String(requestId) : '/requests'}
    >
      <RequestForm isCreate={isCreate} requestId={requestId} />
    </RouteDrawer>
  );
}

function RequestForm({ isCreate, requestId }: { isCreate: boolean; requestId?: string }) {
  const close = useRouteSurfaceClose();
  const identity = useGetIdentity<{ id?: string | number }>();
  const me = identity.data?.id;
  const record = useRecord<ProjectRequest>(RQ.requests, isCreate ? undefined : requestId, []);
  const write = useWrite(RQ.requests);
  const approvalWrite = useWrite(RQ.approvals);
  const types = useRecords<ProjectType>(RQ.types, { size: 100, sort: 'sort' });
  const departments = useRecords<{ id: string | number; title: string }>('departments', {
    filters: [{ field: 'node_type', operator: 'eq', value: 'department' }],
    size: 50,
    sort: 'title',
    fields: ['id', 'title'],
  });
  const [values, setValues] = useState<Values>(EMPTY);
  const [hydrated, setHydrated] = useState(!requestId);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    const r = record.data?.data;
    if (r && !hydrated) {
      setValues(pick(r));
      setHydrated(true);
    }
  }, [record.data, hydrated]);
  const set = (key: keyof Values, value: string | number) => setValues((prev) => ({ ...prev, [key]: value }));
  async function save(submit: boolean) {
    const title = values.title.trim();
    if (!title) {
      setError('请填写项目名称');
      return;
    }
    if (
      values.planned_start_date &&
      values.planned_end_date &&
      values.planned_end_date < values.planned_start_date
    ) {
      setError('计划完成日期不能早于计划开始日期');
      return;
    }
    setError('');
    setBusy(submit ? 'submit' : 'draft');
    try {
      const typeName = types.data?.data.find((t) => String(t.id) === values.projectTypeId)?.name || null;
      const payload: Record<string, unknown> = {
        title,
        projectTypeId: values.projectTypeId || null,
        project_type_name: typeName,
        departmentId: values.departmentId || null,
        ownerId: values.ownerId || null,
        applicantId: me || null,
        planned_start_date: values.planned_start_date || null,
        planned_end_date: values.planned_end_date || null,
        budget_estimate: budgetNumber(values.budget_estimate),
        background: values.background.trim() || null,
        objective: values.objective.trim() || null,
        scope: values.scope.trim() || null,
        deliverable: values.deliverable.trim() || null,
        benefit: values.benefit.trim() || null,
        risk_note: values.risk_note.trim() || null,
        attachment_url: values.attachment_url.trim() || null,
        status: submit ? 'submitted' : 'draft',
        submitted_at: submit ? new Date().toISOString() : null,
      };
      if (isCreate) payload.request_no = nextRequestNo();
      const saved = (await write.mutateAsync({ id: isCreate ? undefined : requestId, values: payload })) as {
        data?: { id?: string | number };
      };
      const newId = isCreate ? saved?.data?.id : requestId;
      if (submit && newId) {
        await approvalWrite.mutateAsync({
          values: {
            requestId: newId,
            action: 'submit',
            operatorId: me || null,
            from_status: 'draft',
            to_status: 'submitted',
            operated_at: new Date().toISOString(),
          },
        });
      }
      close();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy('');
    }
  }
  return (
    <State loading={Boolean(requestId && !hydrated)} error={record.error} retry={() => record.refetch()}>
      <form
        className="editor-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(false);
        }}
      >
        <div className="editor-body">
          <div className="editor-sections">
            <FormSection title="立项信息" columns={3}>
              <Field label="项目名称" required wide>
                <input
                  value={values.title}
                  placeholder="例如：新能源壳体结构样品开发"
                  onChange={(e) => set('title', e.target.value)}
                />
              </Field>
              <Field label="项目类型" required>
                <SearchSelect value={values.projectTypeId} onChange={(e) => set('projectTypeId', e.target.value)}>
                  <option value="">请选择类型</option>
                  {(types.data?.data || []).map((t) => (
                    <option key={t.id} value={String(t.id)}>
                      {t.name}
                    </option>
                  ))}
                </SearchSelect>
              </Field>
              <Field label="所属部门">
                <SearchSelect value={values.departmentId} onChange={(e) => set('departmentId', e.target.value)}>
                  <option value="">请选择部门</option>
                  {(departments.data?.data || []).map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.title}
                    </option>
                  ))}
                </SearchSelect>
              </Field>
              <Field label="项目负责人">
                <PersonSelect
                  label="项目负责人"
                  value={values.ownerId}
                  onChange={(value) => set('ownerId', value ?? '')}
                />
              </Field>
            </FormSection>
            <FormSection title="计划与预算" columns={3}>
              <Field label="计划开始日期">
                <input
                  type="date"
                  value={values.planned_start_date}
                  onChange={(e) => set('planned_start_date', e.target.value)}
                />
              </Field>
              <Field label="计划完成日期">
                <input
                  type="date"
                  value={values.planned_end_date}
                  onChange={(e) => set('planned_end_date', e.target.value)}
                />
              </Field>
              <Field label="预算金额（元）">
                <input
                  type="number"
                  min={0}
                  step="1000"
                  value={values.budget_estimate}
                  onChange={(e) => set('budget_estimate', e.target.value)}
                />
              </Field>
            </FormSection>
            <FormSection title="立项说明">
              <Field label="背景与必要性">
                <textarea
                  rows={3}
                  value={values.background}
                  placeholder="为什么现在要做这个项目？"
                  onChange={(e) => set('background', e.target.value)}
                />
              </Field>
              <Field label="项目目标">
                <textarea
                  rows={3}
                  value={values.objective}
                  placeholder="希望达成的量化目标"
                  onChange={(e) => set('objective', e.target.value)}
                />
              </Field>
              <Field label="范围与边界">
                <textarea
                  rows={2}
                  value={values.scope}
                  placeholder="包含什么、不包含什么"
                  onChange={(e) => set('scope', e.target.value)}
                />
              </Field>
              <Field label="主要交付物">
                <textarea
                  rows={2}
                  value={values.deliverable}
                  placeholder="图纸、样件、报告、系统等"
                  onChange={(e) => set('deliverable', e.target.value)}
                />
              </Field>
              <Field label="预期收益">
                <textarea
                  rows={2}
                  value={values.benefit}
                  placeholder="金额、效率、质量或客户价值"
                  onChange={(e) => set('benefit', e.target.value)}
                />
              </Field>
              <Field label="风险与对策">
                <textarea
                  rows={2}
                  value={values.risk_note}
                  onChange={(e) => set('risk_note', e.target.value)}
                />
              </Field>
            </FormSection>
            <FormSection title="附件资料" columns={1}>
              <Field label="附件链接" wide>
                <input
                  value={values.attachment_url}
                  placeholder="https://… 立项材料、报价单等"
                  onChange={(e) => set('attachment_url', e.target.value)}
                />
              </Field>
            </FormSection>
          </div>
          {error && (
            <div className="form-error" role="alert">
              <p>{error}</p>
            </div>
          )}
        </div>
        <RouteDrawerFooter className="flex-row justify-end">
          <Button type="button" variant="outline" onClick={() => close()}>
            取消
          </Button>
          <Button type="button" variant="outline" disabled={Boolean(busy)} onClick={() => void save(false)}>
            {busy === 'draft' ? '正在保存…' : '保存草稿'}
          </Button>
          <Button type="button" disabled={Boolean(busy)} onClick={() => void save(true)}>
            {busy === 'submit' ? '正在提交…' : '提交审批'}
          </Button>
        </RouteDrawerFooter>
      </form>
    </State>
  );
}
