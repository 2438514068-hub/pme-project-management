import { useState } from 'react';
import { AclPage } from '@/extensions/nocobase-acl';
import { useRecords, useWrite } from './data';
import { RQ, type ProjectType, type StageTemplate } from './w1';
import { Button, Field, PageTitle, Section, State } from './ui';
import { messageOf } from './domain';
import { SearchSelect } from './SearchSelect';

interface TypeForm {
  name: string;
  code: string;
  description: string;
  sort: string;
  active: boolean;
}
interface TemplateForm {
  name: string;
  order_no: string;
  required: boolean;
  deliverables: string;
  acceptance_criteria: string;
  remark: string;
}

const EMPTY_TYPE: TypeForm = { name: '', code: '', description: '', sort: '', active: true };
const EMPTY_TEMPLATE: TemplateForm = {
  name: '',
  order_no: '',
  required: true,
  deliverables: '',
  acceptance_criteria: '',
  remark: '',
};

export default function ProjectTypes() {
  const types = useRecords<ProjectType>(RQ.types, { size: 100, sort: 'sort' });
  const typeWrite = useWrite(RQ.types);
  const [typeForm, setTypeForm] = useState<TypeForm>(EMPTY_TYPE);
  const [editingType, setEditingType] = useState<string | null>(null);
  const [selectedType, setSelectedType] = useState('');
  const [typeError, setTypeError] = useState('');
  const [typeBusy, setTypeBusy] = useState(false);

  const templates = useRecords<StageTemplate>(RQ.templates, {
    size: 200,
    sort: 'order_no',
    filters: [{ field: 'projectTypeId', operator: 'eq', value: selectedType || -1 }],
    enabled: Boolean(selectedType),
  });
  const templateWrite = useWrite(RQ.templates);
  const [templateForm, setTemplateForm] = useState<TemplateForm>(EMPTY_TEMPLATE);
  const [editingTemplate, setEditingTemplate] = useState<string | null>(null);
  const [templateError, setTemplateError] = useState('');
  const [templateBusy, setTemplateBusy] = useState(false);

  function editType(t: ProjectType) {
    setEditingType(String(t.id));
    setTypeForm({
      name: t.name || '',
      code: t.code || '',
      description: t.description || '',
      sort: t.sort ? String(t.sort) : '',
      active: t.active !== false,
    });
  }
  async function saveType() {
    if (!typeForm.name.trim()) {
      setTypeError('请填写类型名称');
      return;
    }
    setTypeBusy(true);
    setTypeError('');
    try {
      await typeWrite.mutateAsync({
        id: editingType || undefined,
        values: {
          name: typeForm.name.trim(),
          code: typeForm.code.trim() || null,
          description: typeForm.description.trim() || null,
          sort: typeForm.sort ? Number(typeForm.sort) : null,
          active: typeForm.active,
        },
      });
      setEditingType(null);
      setTypeForm(EMPTY_TYPE);
    } catch (e) {
      setTypeError(messageOf(e));
    } finally {
      setTypeBusy(false);
    }
  }
  async function removeType(t: ProjectType) {
    if (!window.confirm('删除类型「' + t.name + '」？已引用该类型的申请与模板不会被自动删除。')) return;
    await typeWrite.mutateAsync({ id: t.id, remove: true });
  }
  function editTemplate(t: StageTemplate) {
    setEditingTemplate(String(t.id));
    setTemplateForm({
      name: t.name || '',
      order_no: t.order_no ? String(t.order_no) : '',
      required: t.required !== false,
      deliverables: t.deliverables || '',
      acceptance_criteria: t.acceptance_criteria || '',
      remark: t.remark || '',
    });
  }
  async function saveTemplate() {
    if (!selectedType) {
      setTemplateError('请先选择项目类型');
      return;
    }
    if (!templateForm.name.trim()) {
      setTemplateError('请填写阶段名称');
      return;
    }
    setTemplateBusy(true);
    setTemplateError('');
    try {
      await templateWrite.mutateAsync({
        id: editingTemplate || undefined,
        values: {
          projectTypeId: selectedType,
          name: templateForm.name.trim(),
          order_no: templateForm.order_no ? Number(templateForm.order_no) : null,
          required: templateForm.required,
          deliverables: templateForm.deliverables.trim() || null,
          acceptance_criteria: templateForm.acceptance_criteria.trim() || null,
          remark: templateForm.remark.trim() || null,
        },
      });
      setEditingTemplate(null);
      setTemplateForm(EMPTY_TEMPLATE);
    } catch (e) {
      setTemplateError(messageOf(e));
    } finally {
      setTemplateBusy(false);
    }
  }
  async function removeTemplate(t: StageTemplate) {
    if (!window.confirm('删除阶段模板「' + t.name + '」？')) return;
    await templateWrite.mutateAsync({ id: t.id, remove: true });
  }
  return (
    <AclPage allOf={[{ resource: RQ.types, action: 'list' }]}>
      <PageTitle title="项目类型设置" subtitle="维护项目类型字典与各类型的标准阶段模板，派发项目后自动套用。" />
      <Section title="项目类型">
        <div className="w1-type-form">
          <Field label="类型名称" required>
            <input
              value={typeForm.name}
              placeholder="例如：研发样品项目"
              onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
            />
          </Field>
          <Field label="编码">
            <input
              value={typeForm.code}
              placeholder="RD_SAMPLE"
              onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value })}
            />
          </Field>
          <Field label="排序">
            <input
              type="number"
              value={typeForm.sort}
              onChange={(e) => setTypeForm({ ...typeForm, sort: e.target.value })}
            />
          </Field>
          <Field label="启用">
            <label className="w1-checkbox">
              <input
                type="checkbox"
                checked={typeForm.active}
                onChange={(e) => setTypeForm({ ...typeForm, active: e.target.checked })}
              />
              启用
            </label>
          </Field>
          <Field label="类型说明" wide>
            <input
              value={typeForm.description}
              onChange={(e) => setTypeForm({ ...typeForm, description: e.target.value })}
            />
          </Field>
          <div className="w1-actions">
            <Button disabled={typeBusy} onClick={() => void saveType()}>
              {editingType ? '保存修改' : '新增类型'}
            </Button>
            {editingType && (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingType(null);
                  setTypeForm(EMPTY_TYPE);
                }}
              >
                取消编辑
              </Button>
            )}
          </div>
        </div>
        {typeError && (
          <div className="form-error" role="alert">
            <p>{typeError}</p>
          </div>
        )}
        <State
          loading={types.isLoading}
          error={types.error}
          empty={!types.data?.data.length}
          retry={() => types.refetch()}
        >
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>排序</th>
                  <th>类型名称</th>
                  <th>编码</th>
                  <th>说明</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {(types.data?.data || []).map((t) => (
                  <tr key={t.id}>
                    <td>{t.sort ?? '—'}</td>
                    <td>
                      <button className="record-title" onClick={() => setSelectedType(String(t.id))}>
                        {t.name}
                      </button>
                    </td>
                    <td>{t.code || '—'}</td>
                    <td>{t.description || '—'}</td>
                    <td>{t.active === false ? '停用' : '启用'}</td>
                    <td>
                      <button className="link-button" onClick={() => editType(t)}>
                        编辑
                      </button>
                      <button className="link-button danger" onClick={() => void removeType(t)}>
                        删除
                      </button>
                      <button className="link-button" onClick={() => setSelectedType(String(t.id))}>
                        阶段模板
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </State>
      </Section>
      <Section
        title={
          '阶段模板' +
          (selectedType
            ? ' · ' + (types.data?.data.find((t) => String(t.id) === selectedType)?.name || '')
            : '')
        }
        action={
          <SearchSelect
            className="filter-select"
            aria-label="选择项目类型"
            value={selectedType}
            onChange={(e) => {
              setSelectedType(e.target.value);
              setEditingTemplate(null);
              setTemplateForm(EMPTY_TEMPLATE);
            }}
          >
            <option value="">选择项目类型</option>
            {(types.data?.data || []).map((t) => (
              <option key={t.id} value={String(t.id)}>
                {t.name}
              </option>
            ))}
          </SearchSelect>
        }
      >
        <div className="w1-template-form">
          <Field label="阶段名称" required>
            <input
              value={templateForm.name}
              placeholder="例如：方案设计"
              onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })}
            />
          </Field>
          <Field label="序号">
            <input
              type="number"
              value={templateForm.order_no}
              onChange={(e) => setTemplateForm({ ...templateForm, order_no: e.target.value })}
            />
          </Field>
          <Field label="必选">
            <label className="w1-checkbox">
              <input
                type="checkbox"
                checked={templateForm.required}
                onChange={(e) => setTemplateForm({ ...templateForm, required: e.target.checked })}
              />
              必选阶段
            </label>
          </Field>
          <Field label="交付物">
            <input
              value={templateForm.deliverables}
              onChange={(e) => setTemplateForm({ ...templateForm, deliverables: e.target.value })}
            />
          </Field>
          <Field label="验收标准" wide>
            <input
              value={templateForm.acceptance_criteria}
              onChange={(e) => setTemplateForm({ ...templateForm, acceptance_criteria: e.target.value })}
            />
          </Field>
          <Field label="说明" wide>
            <input
              value={templateForm.remark}
              onChange={(e) => setTemplateForm({ ...templateForm, remark: e.target.value })}
            />
          </Field>
          <div className="w1-actions">
            <Button disabled={templateBusy} onClick={() => void saveTemplate()}>
              {editingTemplate ? '保存修改' : '新增阶段'}
            </Button>
            {editingTemplate && (
              <Button
                variant="outline"
                onClick={() => {
                  setEditingTemplate(null);
                  setTemplateForm(EMPTY_TEMPLATE);
                }}
              >
                取消编辑
              </Button>
            )}
          </div>
        </div>
        {templateError && (
          <div className="form-error" role="alert">
            <p>{templateError}</p>
          </div>
        )}
        <State
          loading={Boolean(selectedType) && templates.isLoading}
          error={templates.error}
          empty={Boolean(selectedType) && !templates.data?.data.length}
          retry={() => templates.refetch()}
        >
          {selectedType ? (
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>阶段名称</th>
                    <th>必选</th>
                    <th>交付物</th>
                    <th>验收标准</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {(templates.data?.data || []).map((t) => (
                    <tr key={t.id}>
                      <td>{t.order_no ?? '—'}</td>
                      <td>{t.name}</td>
                      <td>{t.required === false ? '否' : '是'}</td>
                      <td>{t.deliverables || '—'}</td>
                      <td>{t.acceptance_criteria || '—'}</td>
                      <td>
                        <button className="link-button" onClick={() => editTemplate(t)}>
                          编辑
                        </button>
                        <button className="link-button danger" onClick={() => void removeTemplate(t)}>
                          删除
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="form-help">请选择项目类型查看阶段模板。</p>
          )}
        </State>
      </Section>
    </AclPage>
  );
}
