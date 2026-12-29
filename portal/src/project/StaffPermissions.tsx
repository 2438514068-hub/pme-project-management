import { useDeferredValue, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeCheck,
  CircleAlert,
  Download,
  FileSpreadsheet,
  History,
  Link2,
  LoaderCircle,
  MapPinned,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Unlink2,
  Upload,
  UserCheck,
  UserRoundCog,
  UsersRound,
  X,
} from 'lucide-react';
import { AccessDenied } from '@/components/access-control/access-denied';
import { Button, Field, PageTitle, Pager, Section, State } from './ui';
import {
  staffAction,
  staffMessage,
  useStaffMe,
  type StaffAccountOption,
  type StaffAudit,
  type StaffFilters,
  type StaffImportPlan,
  type StaffImportResult,
  type StaffImportRow,
  type StaffInput,
  type StaffListResponse,
  type StaffMe,
  type StaffOptions,
  type StaffRecord,
} from './staff-api';
import {
  auditActionLabel,
  auditChangeText,
  formatStaffTime,
  nextStaffAdminRole,
  normalizeImportSheet,
  processLabels,
  regionLabels,
  roleLabelsOf,
  staffRecordInput,
  staffRoleFilters,
  staffRoleLabels,
} from './staff-format';
import './staff-permissions.css';
import { SearchSelect } from './SearchSelect';

const PAGE_SIZE = 15;
const STAFF_KEY = ['project-app', 'staff-permissions'];
const EMPTY_FORM: StaffInput = {
  name: '',
  employeeNo: '',
  processCode: '',
  regionCode: '',
  adminRole: null,
  processSenior: false,
  regionSenior: false,
  active: true,
  userId: null,
};
const EMPTY_IMPORT_ERROR = '请选择有效的 .xlsx、.xls 或 .csv 文件';

export default function StaffPermissions() {
  const me = useStaffMe();
  if (me.isLoading) {
    return (
      <div className="staff-page">
        <PageTitle title="人员权限" subtitle="维护门户人员名册、系统账号与职责身份。" />
        <div className="page-state" role="status">
          <LoaderCircle className="animate-spin" size={23} />
          正在确认权限
        </div>
      </div>
    );
  }
  if (me.error || !me.data) {
    return (
      <div className="staff-page">
        <PageTitle title="人员权限" subtitle="维护门户人员名册、系统账号与职责身份。" />
        <State error={new Error(staffMessage(me.error))} retry={() => void me.refetch()} />
      </div>
    );
  }
  if (!me.data.canManageStaff) {
    return (
      <div className="staff-page">
        <PageTitle title="人员权限" subtitle="维护门户人员名册、系统账号与职责身份。" />
        <AccessDenied
          title="仅管理员可访问"
          description="当前账号可以继续处理业务范围内的工作。如需维护人员权限，请联系管理员为你的账号添加「经理」或「PMO」身份。"
        />
      </div>
    );
  }
  return <StaffManager me={me.data} />;
}

function StaffManager({ me }: { me: StaffMe }) {
  const cache = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search.trim());
  const [processCode, setProcessCode] = useState('');
  const [regionCode, setRegionCode] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [editor, setEditor] = useState<{ record?: StaffRecord } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<{ id?: string; name: string } | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'success' | 'danger' } | null>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const filters: StaffFilters = {
    page,
    pageSize: PAGE_SIZE,
    search: deferredSearch || undefined,
    processCode: processCode || undefined,
    regionCode: regionCode || undefined,
    role: role || undefined,
    status: status || undefined,
  };
  const list = useQuery({
    queryKey: [...STAFF_KEY, 'list', filters],
    queryFn: ({ signal }) => staffAction<StaffListResponse>('list', filters, signal),
    placeholderData: (previous) => previous,
  });
  const options = useQuery({
    queryKey: [...STAFF_KEY, 'options'],
    queryFn: ({ signal }) => staffAction<StaffOptions>('options', {}, signal),
  });
  const recordOptions: StaffOptions = options.data || {
    users: [],
    processes: Object.keys(processLabels),
    regions: Object.keys(regionLabels),
  };
  const hasFilter = Boolean(deferredSearch || processCode || regionCode || role || status);
  const summary = list.data?.summary;
  const rows = list.data?.rows || [];

  async function refresh() {
    await cache.invalidateQueries({ queryKey: STAFF_KEY });
  }
  async function afterSave(changed: boolean, created: boolean) {
    setEditor(null);
    setNotice({ tone: 'success', text: changed ? (created ? '人员档案已新增' : '人员权限已更新') : '资料未变化，无需更新' });
    await refresh();
  }
  async function afterImport(result: StaffImportResult) {
    setImportOpen(false);
    setNotice({ tone: 'success', text: `导入完成：新增 ${result.created} 人，更新 ${result.updated} 人，未变化 ${result.unchanged} 人` });
    await refresh();
  }
  async function toggleActive(record: StaffRecord) {
    if (
      record.active &&
      !window.confirm(
        `停用「${record.name}」？停用后该人员将立即失去门户访问权限，名单记录可随时恢复。${
          record.adminRole ? '同时会暂停其管理员权限。' : ''
        }`
      )
    )
      return;
    setToggling(record.id);
    try {
      const result = await staffAction<{ record: StaffRecord; changed: boolean }>('save', {
        ...staffRecordInput(record),
        active: !record.active,
      });
      setNotice({ tone: 'success', text: result.changed ? (record.active ? '人员已停用' : '人员已恢复启用') : '状态未变化' });
      await refresh();
    } catch (error) {
      setNotice({ tone: 'danger', text: staffMessage(error) });
    } finally {
      setToggling(null);
    }
  }
  function clearFilters() {
    setSearch('');
    setProcessCode('');
    setRegionCode('');
    setRole('');
    setStatus('');
    setPage(1);
  }
  function summaryFilter(kind: 'total' | 'active' | 'manager' | 'pmo' | 'processSenior' | 'regionSenior' | 'unlinked') {
    if (kind === 'total') return clearFilters();
    setSearch('');
    setProcessCode('');
    setRegionCode('');
    setPage(1);
    if (kind === 'active') {
      setStatus('active');
      setRole('');
    } else {
      setStatus('');
      setRole(kind);
    }
  }
  function summaryActive(kind: string) {
    if (kind === 'total') return !hasFilter;
    if (kind === 'active') return status === 'active' && !role;
    return role === kind;
  }

  return (
    <div className="staff-page">
      <PageTitle title="人员权限" subtitle="统一维护门户人员名册、系统账号与职责身份。身份调整后立即生效。">
        <Button variant="outline" onClick={() => setHistoryTarget({ name: '全部人员' })}>
          <History size={15} />
          授权记录
        </Button>
        <Button variant="outline" onClick={() => setImportOpen(true)}>
          <Upload size={15} />
          导入名单
        </Button>
        <Button onClick={() => setEditor({})}>
          <Plus size={15} />
          新增人员
        </Button>
      </PageTitle>

      <div className="staff-rule-banner">
        <div className="staff-rule-icon">
          <ShieldCheck size={21} />
        </div>
        <div>
          <strong>授权按职责范围生效</strong>
          <p>
            经理和 PMO 均可维护人员、账号与授权，二者权限相同且不可同时授予；制程负责人的授权范围为本人负责制程下的全部内容，制程-区域负责人的授权范围为本人负责制程下、本人负责区域的内容。职责身份按权限并集生效，停用后保留档案但立即失去门户访问权限。
          </p>
        </div>
      </div>

      {notice && (
        <div className={`staff-notice ${notice.tone}`} role={notice.tone === 'danger' ? 'alert' : 'status'}>
          {notice.tone === 'success' ? <BadgeCheck size={17} /> : <CircleAlert size={17} />}
          <span>{notice.text}</span>
          <button type="button" aria-label="关闭提示" onClick={() => setNotice(null)}>
            <X size={15} />
          </button>
        </div>
      )}

      {summary && (
        <div className="staff-summary" aria-label="人员授权摘要">
          <SummaryCard
            label="名册人数"
            value={summary.total}
            hint={`${summary.active} 人启用`}
            icon={<UsersRound />}
            active={summaryActive('total')}
            onClick={() => summaryFilter('total')}
          />
          <SummaryCard
            label="经理"
            value={summary.managers}
            hint="与 PMO 权限相同"
            icon={<UserRoundCog />}
            active={summaryActive('manager')}
            onClick={() => summaryFilter('manager')}
          />
          <SummaryCard
            label="PMO"
            value={summary.pmos}
            hint="与经理权限相同"
            icon={<ShieldCheck />}
            active={summaryActive('pmo')}
            onClick={() => summaryFilter('pmo')}
          />
          <SummaryCard
            label={staffRoleLabels.processSenior}
            value={summary.processSeniors}
            hint="按制程范围授权"
            icon={<BadgeCheck />}
            active={summaryActive('processSenior')}
            onClick={() => summaryFilter('processSenior')}
          />
          <SummaryCard
            label={staffRoleLabels.regionSenior}
            value={summary.regionSeniors}
            hint="按制程-区域范围授权"
            icon={<MapPinned />}
            active={summaryActive('regionSenior')}
            onClick={() => summaryFilter('regionSenior')}
          />
          <SummaryCard
            label="未关联账号"
            value={summary.unlinked}
            hint="需绑定后才能登录"
            icon={<Unlink2 />}
            active={summaryActive('unlinked')}
            onClick={() => summaryFilter('unlinked')}
          />
        </div>
      )}
      {summary?.latestChange && (
        <p className="staff-last-change">
          <History size={13} />
          最近变更：{summary.latestChange.actorName} · {auditActionLabel(summary.latestChange.action)}
          {summary.latestChange.employeeNo ? ` · 工号 ${summary.latestChange.employeeNo}` : ''} · {formatStaffTime(summary.latestChange.createdAt)}
        </p>
      )}

      <Section title="人员名册">
        <div className="staff-toolbar">
          <label className="staff-search">
            <Search size={16} />
            <input
              aria-label="搜索人员姓名、工号或登录账号"
              placeholder="搜索姓名、工号或登录账号…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
            {search && (
              <button type="button" aria-label="清空搜索" onClick={() => { setSearch(''); setPage(1); }}>
                <X size={14} />
              </button>
            )}
          </label>
          <SearchSelect aria-label="按制程筛选" value={processCode} onChange={(event) => { setProcessCode(event.target.value); setPage(1); }}>
            <option value="">全部制程</option>
            {(recordOptions.processes.length ? recordOptions.processes : Object.keys(processLabels)).map((code) => (
              <option key={code} value={code}>{processLabels[code] || code}</option>
            ))}
          </SearchSelect>
          <SearchSelect aria-label="按区域筛选" value={regionCode} onChange={(event) => { setRegionCode(event.target.value); setPage(1); }}>
            <option value="">全部区域</option>
            {(recordOptions.regions.length ? recordOptions.regions : Object.keys(regionLabels)).map((code) => (
              <option key={code} value={code}>{regionLabels[code] || code}</option>
            ))}
          </SearchSelect>
          <SearchSelect aria-label="按身份筛选" value={role} onChange={(event) => { setRole(event.target.value); setStatus(''); setPage(1); }}>
            {staffRoleFilters.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </SearchSelect>
          <SearchSelect aria-label="按启用状态筛选" value={status} onChange={(event) => { setStatus(event.target.value); setRole(''); setPage(1); }}>
            <option value="">全部状态</option>
            <option value="active">启用</option>
            <option value="disabled">停用</option>
          </SearchSelect>
          {hasFilter && (
            <button type="button" className="staff-clear-filter" onClick={clearFilters}>
              清除筛选
            </button>
          )}
          <span className="staff-count">{hasFilter ? '符合条件 ' : '共 '}{list.data?.total ?? 0} 人</span>
        </div>

        <State
          loading={list.isLoading}
          error={list.error ? new Error(staffMessage(list.error)) : undefined}
          empty={!list.isLoading && !list.error && rows.length === 0}
          retry={() => void list.refetch()}
        >
          {hasFilter && rows.length === 0 ? (
            <div className="page-state">
              <UsersRound size={28} />
              <strong>没有符合条件的人员</strong>
              <span>可以调整搜索词或筛选条件，或清除筛选查看完整名册。</span>
              <Button variant="outline" onClick={clearFilters}>清除筛选</Button>
            </div>
          ) : (
            <div className="data-table-wrap staff-table-wrap">
              <table className="data-table staff-table" aria-label="门户人员名册">
                <thead>
                  <tr>
                    <th>人员</th>
                    <th>制程</th>
                    <th>区域</th>
                    <th>职责身份</th>
                    <th>登录账号</th>
                    <th>状态</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((record) => {
                    const roles = roleLabelsOf(record);
                    const busy = toggling === record.id;
                    return (
                      <tr key={record.id} aria-busy={busy}>
                        <td data-label="人员">
                          <div className="staff-person">
                            <span className="staff-avatar" aria-hidden="true">{record.name.slice(0, 1)}</span>
                            <span>
                              <strong>{record.name}</strong>
                              <small>工号 {record.employeeNo}</small>
                            </span>
                          </div>
                        </td>
                        <td data-label="制程"><span className="staff-scope">{processLabels[record.processCode] || record.processCode}</span></td>
                        <td data-label="区域"><span className="staff-scope">{regionLabels[record.regionCode] || record.regionCode}</span></td>
                        <td data-label="职责身份">
                          <div className="staff-roles">
                            {roles.length ? roles.map((label) => (
                              <span
                                key={label}
                                className={'staff-role ' + (label === staffRoleLabels.manager || label === staffRoleLabels.pmo ? 'admin' : '')}
                              >
                                {label}
                              </span>
                            )) : <span className="staff-role ordinary">普通成员</span>}
                          </div>
                        </td>
                        <td data-label="登录账号">
                          {record.userId ? (
                            <span className="staff-account">
                              <Link2 size={13} />
                              <span>
                                {record.accountNickname || record.accountUsername || '已关联账号'}
                                <small>@{record.accountUsername || record.userId}</small>
                              </span>
                            </span>
                          ) : (
                            <span className="staff-unlinked"><Unlink2 size={13} />未关联账号</span>
                          )}
                        </td>
                        <td data-label="状态">
                          <span className={'staff-status ' + (record.active ? 'enabled' : 'disabled')}>
                            <i />
                            {record.active ? '启用' : '停用'}
                          </span>
                        </td>
                        <td data-label="操作">
                          <div className="staff-actions">
                            <button type="button" className="staff-link" disabled={busy} onClick={() => setEditor({ record })}>
                              <Pencil size={13} />编辑
                            </button>
                            <button type="button" className="staff-link" onClick={() => setHistoryTarget({ id: record.id, name: record.name })}>
                              <History size={13} />记录
                            </button>
                            <button type="button" className={'staff-link ' + (record.active ? 'danger' : 'restore')} disabled={busy} onClick={() => void toggleActive(record)}>
                              {busy ? <LoaderCircle className="animate-spin" size={13} /> : record.active ? <Trash2 size={13} /> : <UserCheck size={13} />}
                              {record.active ? '停用' : '启用'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {rows.length > 0 && (
            <Pager page={page} total={list.data?.total || 0} size={PAGE_SIZE} onChange={setPage} />
          )}
        </State>
        <p className="staff-foot-note">
          原生管理员权限由 NocoBase 内置角色提供。即使停用名册档案或撤销管理员身份，原生管理员仍可进入系统后台。
        </p>
      </Section>

      {editor && (
        <StaffEditorDialog
          key={editor.record?.id || 'new'}
          record={editor.record}
          me={me}
          options={recordOptions}
          onClose={() => setEditor(null)}
          onSaved={afterSave}
        />
      )}
      {historyTarget && <StaffHistoryDialog target={historyTarget} onClose={() => setHistoryTarget(null)} />}
      {importOpen && <StaffImportDialog onClose={() => setImportOpen(false)} onImported={afterImport} />}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  hint,
  icon,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={'staff-summary-card ' + (active ? 'selected' : '')} aria-pressed={active} onClick={onClick}>
      <span className="staff-summary-icon">{icon}</span>
      <span>
        <small>{label}</small>
        <strong>{value}</strong>
        <em>{hint}</em>
      </span>
      <ArrowRight size={15} />
    </button>
  );
}

function StaffModal({
  title,
  description,
  onClose,
  children,
  wide = false,
  footer,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  footer?: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  return (
    <div className="staff-modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={'staff-modal ' + (wide ? 'wide' : '')} role="dialog" aria-modal="true" aria-label={title}>
        <header className="staff-modal-head">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button ref={closeRef} type="button" className="staff-modal-close" aria-label="关闭窗口" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="staff-modal-body">{children}</div>
        {footer && <footer className="staff-modal-foot">{footer}</footer>}
      </section>
    </div>
  );
}

function StaffEditorDialog({
  record,
  me,
  options,
  onClose,
  onSaved,
}: {
  record?: StaffRecord;
  me: StaffMe;
  options: StaffOptions;
  onClose: () => void;
  onSaved: (changed: boolean, created: boolean) => Promise<void>;
}) {
  const [form, setForm] = useState<StaffInput>(() => (record ? staffRecordInput(record) : EMPTY_FORM));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof StaffInput>(key: K, value: StaffInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const self = Boolean(record && me.profile?.id === record.id);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const clean: StaffInput = {
      ...form,
      name: form.name.trim(),
      employeeNo: form.employeeNo.trim(),
      userId: form.userId || null,
    };
    if (!clean.name) return setError('请填写姓名');
    if (clean.name.length > 100) return setError('姓名不能超过 100 个字符');
    if (!clean.employeeNo) return setError('请填写工号');
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(clean.employeeNo)) return setError('工号仅支持字母、数字、下划线、点和短横线，最多 64 位');
    if (!processLabels[clean.processCode]) return setError('请选择有效的制程');
    if (!regionLabels[clean.regionCode]) return setError('请选择有效的区域');
    if (record?.adminRole && !clean.adminRole) {
      if (self) {
        if (!window.confirm('你正在撤销自己的管理员身份。保存后将立即无法再管理其他人员，确认继续？')) return;
      } else if (!window.confirm(`撤销「${record.name}」的管理员身份？保存后立即生效。`)) {
        return;
      }
    }
    if (record?.active && !clean.active) {
      if (!window.confirm(`停用「${record.name}」？停用后该人员将立即失去门户访问权限，名单档案会保留，可随时恢复。`)) return;
    }
    if (record?.userId && record.userId !== clean.userId) {
      const message = clean.userId ? '更换该人员的关联登录账号？保存后旧账号立即失去关联权限。' : '解除该人员的登录账号关联？保存后该人员将无法登录门户。';
      if (!window.confirm(message)) return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await staffAction<{ record: StaffRecord; changed: boolean }>('save', {
        ...clean,
        ...(record ? { id: record.id } : {}),
      });
      await onSaved(result.changed, !record);
    } catch (cause) {
      setError(staffMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <StaffModal
      title={record ? '编辑人员权限' : '新增人员'}
      description={record ? `正在编辑 ${record.name} · 工号 ${record.employeeNo}` : '建立人员档案，并按职责授予门户身份。保存后立即生效。'}
      onClose={onClose}
    >
      <form className="staff-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="staff-form-grid">
          <Field label="姓名" required>
            <input autoFocus value={form.name} maxLength={100} placeholder="人员真实姓名" onChange={(event) => set('name', event.target.value)} />
          </Field>
          <Field label="工号" required>
            <input value={form.employeeNo} maxLength={64} placeholder="例如 2438514068" onChange={(event) => set('employeeNo', event.target.value)} />
          </Field>
          <Field label="制程" required>
            <SearchSelect value={form.processCode} onChange={(event) => set('processCode', event.target.value)}>
              <option value="">请选择制程</option>
              {options.processes.map((code) => <option key={code} value={code}>{processLabels[code] || code}</option>)}
            </SearchSelect>
          </Field>
          <Field label="区域" required>
            <SearchSelect value={form.regionCode} onChange={(event) => set('regionCode', event.target.value)}>
              <option value="">请选择区域</option>
              {options.regions.map((code) => <option key={code} value={code}>{regionLabels[code] || code}</option>)}
            </SearchSelect>
          </Field>
          <Field label="关联登录账号" wide>
            <SearchSelect aria-label="关联登录账号" value={form.userId || ''} onChange={(event) => set('userId', event.target.value || null)}>
              <option value="">暂不关联账号</option>
              {options.users.map((account) => (
                <StaffAccountChoice key={account.id} account={account} currentId={record?.id || ''} />
              ))}
            </SearchSelect>
          </Field>
        </div>
        <p className="staff-field-hint">登录账号必须先由系统管理员在用户管理中创建。一个账号只能关联一位人员；未关联账号或已停用的人员无法登录门户。</p>
        <fieldset className="staff-role-fields">
          <legend>职责身份</legend>
          <div className="staff-role-group-title">
            <strong>管理员身份</strong>
            <small>经理和 PMO 权限相同、互斥，可选其一或都不选。</small>
          </div>
          <div className="staff-admin-role-options" role="group" aria-label="管理员身份">
            <RoleCheck
              checked={form.adminRole === 'manager'}
              disabled={form.adminRole === 'pmo'}
              onChange={(checked) => set('adminRole', nextStaffAdminRole(form.adminRole, 'manager', checked))}
              title="经理"
              description="可维护人员名册、账号绑定与全部授权，权限与 PMO 相同。"
            />
            <RoleCheck
              checked={form.adminRole === 'pmo'}
              disabled={form.adminRole === 'manager'}
              onChange={(checked) => set('adminRole', nextStaffAdminRole(form.adminRole, 'pmo', checked))}
              title="PMO"
              description="可维护人员名册、账号绑定与全部授权，权限与经理相同。"
            />
          </div>
          <RoleCheck
            checked={form.processSenior}
            onChange={(value) => set('processSenior', value)}
            title={staffRoleLabels.processSenior}
            description="对本人负责制程下的全部项目、任务、文档及其业务动作拥有授权；范围由上方制程决定。"
          />
          <RoleCheck
            checked={form.regionSenior}
            onChange={(value) => set('regionSenior', value)}
            title={staffRoleLabels.regionSenior}
            description="仅对本人负责制程下、且属于本人负责区域的项目、任务、文档及其业务动作拥有授权；范围由上方制程和区域共同决定。"
          />
        </fieldset>
        <label className="staff-active-check">
          <input type="checkbox" checked={form.active} onChange={(event) => set('active', event.target.checked)} />
          <span>
            <strong>启用人员档案</strong>
            <small>关闭后保留档案并立即停用该人员，可随时重新启用。</small>
          </span>
        </label>
        {self && <p className="staff-warning"><CircleAlert size={14} />正在编辑你自己的档案。撤销自己的管理员身份或停用后会立即失去管理入口。</p>}
        {error && <div className="staff-form-error" role="alert"><CircleAlert size={15} />{error}</div>}
        <div className="staff-modal-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
          <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="animate-spin" size={15} />}{record ? '保存权限' : '新增人员'}</Button>
        </div>
      </form>
    </StaffModal>
  );
}

function StaffAccountChoice({ account, currentId }: { account: StaffAccountOption; currentId: string }) {
  const occupied = Boolean(account.linkedProfileId && account.linkedProfileId !== currentId);
  const display = account.label || `${account.nickname || account.username} (@${account.username})`;
  return (
    <option value={account.id} disabled={occupied}>
      {display}{occupied ? ` · 已关联 ${account.linkedName || '其他人员'}` : ''}
    </option>
  );
}

function RoleCheck({
  checked,
  onChange,
  title,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  return (
    <label className={'staff-role-check ' + (checked ? 'checked ' : '') + (disabled ? 'disabled' : '')}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <strong>{title}</strong>
        <small>{description}</small>
      </span>
    </label>
  );
}

function StaffHistoryDialog({ target, onClose }: { target: { id?: string; name: string }; onClose: () => void }) {
  const query = useQuery({
    queryKey: [...STAFF_KEY, 'history', target.id || 'all'],
    queryFn: ({ signal }) =>
      staffAction<{ rows: StaffAudit[] }>('history', target.id ? { id: target.id } : {}, signal),
  });
  return (
    <StaffModal
      title={`授权记录 · ${target.name}`}
      description="记录每次人员资料、账号关联、角色和启停状态变更。最近 200 条记录按时间倒序展示。"
      onClose={onClose}
      wide
    >
      {query.isLoading && <div className="staff-history-state" role="status"><LoaderCircle className="animate-spin" size={19} />正在加载授权记录</div>}
      {query.error && <div className="staff-form-error" role="alert"><CircleAlert size={15} />{staffMessage(query.error)}</div>}
      {!query.isLoading && !query.error && !(query.data?.rows.length) && (
        <div className="staff-history-state"><History size={22} />暂无授权记录</div>
      )}
      <ol className="staff-history-list">
        {(query.data?.rows || []).map((audit) => (
          <li key={audit.id}>
            <span className="staff-history-dot" />
            <div>
              <strong>{auditActionLabel(audit.action)}</strong>
              <p>{auditChangeText(audit)}</p>
              <small>{audit.actorName || '系统'} · {formatStaffTime(audit.createdAt)}{audit.employeeNo ? ` · 工号 ${audit.employeeNo}` : ''}</small>
            </div>
          </li>
        ))}
      </ol>
    </StaffModal>
  );
}

function StaffImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (result: StaffImportResult) => Promise<void>;
}) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<StaffImportRow[]>([]);
  const [plan, setPlan] = useState<StaffImportPlan | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function downloadTemplate() {
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.aoa_to_sheet([['姓名', '工号', '制程', '区域']]);
      sheet['!cols'] = [{ wch: 16 }, { wch: 20 }, { wch: 12 }, { wch: 12 }];
      XLSX.utils.book_append_sheet(workbook, sheet, '人员名单');
      const guide = XLSX.utils.aoa_to_sheet([
        ['填写说明'],
        ['1. 在「人员名单」工作表逐行填写，首行标题不要修改。'],
        ['2. 必填：姓名、工号、制程、区域。工号支持字母、数字、下划线、点和短横线，最多 64 位。'],
        ['3. 制程可选：PME、CF、CB、M/P；区域可选：C、E、N、Q。'],
        ['4. 工号含前导零时，请将该列设置为文本格式后再填写。'],
    ['5. 导入以工号为匹配键；已有人员更新姓名、制程、区域，工号本身不变。已有人员的角色开关和启用状态保持不变。'],
    ['6. 新人员默认启用，不授予任何角色。工号与登录用户名一致时自动关联账号（已有人员仅在尚未绑定时自动补充关联）；未匹配人员可由管理员手动关联。'],
      ]);
      guide['!cols'] = [{ wch: 110 }];
      XLSX.utils.book_append_sheet(workbook, guide, '填写说明');
      XLSX.writeFile(workbook, '人员权限导入模板.xlsx');
    } catch {
      setError('模板生成未完成，请稍后重试');
    }
  }

  async function readFile(file: File) {
    setFileName(file.name);
    setPlan(null);
    setRows([]);
    setError('');
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return setError(EMPTY_IMPORT_ERROR);
    setReading(true);
    try {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('导入文件中没有可读取的工作表');
      const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
      const normalized = normalizeImportSheet(records);
      if (normalized.error) throw new Error(normalized.error);
      setRows(normalized.rows);
      const result = await staffAction<StaffImportPlan>('preview', { rows: normalized.rows });
      setPlan(result);
    } catch (cause) {
      setError(staffMessage(cause));
    } finally {
      setReading(false);
    }
  }

  async function commit() {
    if (!plan?.valid || !rows.length) return;
    if (!window.confirm(`确认导入 ${rows.length} 条人员资料？本次${plan.summary.create ? `新增 ${plan.summary.create} 人、` : ''}${plan.summary.update ? `更新 ${plan.summary.update} 人、` : ''}${plan.summary.unchanged ? `保持 ${plan.summary.unchanged} 人不变、` : ''}操作将一次性生效。`)) return;
    setBusy(true);
    setError('');
    try {
      const result = await staffAction<StaffImportResult>('import', { rows });
      await onImported(result);
    } catch (cause) {
      setError(staffMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <StaffModal
      title="导入人员名单"
      description="批量新增或补充人员资料。先预览校验，再由管理员确认写入。"
      onClose={onClose}
      wide
    >
      <div className="staff-import-top">
        <div>
          <strong><FileSpreadsheet size={18} />使用标准模板</strong>
          <p>支持 Excel (.xlsx / .xls) 与 CSV，按首个工作表读取。所需列：姓名、工号、制程、区域。</p>
        </div>
        <Button variant="outline" type="button" onClick={() => void downloadTemplate()}><Download size={15} />下载模板</Button>
      </div>
      <div className="staff-import-notes">
        <span><ShieldCheck size={14} />新人员默认启用，不授予任何角色；已有人员的角色、状态和账号绑定不会被导入覆盖。</span>
        <span><Link2 size={14} />工号与登录用户名一致时自动关联账号；其余人员在导入后可手动关联。</span>
      </div>
      <input
        ref={fileInput}
        className="staff-file-input"
        type="file"
        aria-label="选择人员名单文件"
        accept=".xlsx,.xls,.csv"
        disabled={busy || reading}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          if (file) void readFile(file);
          event.currentTarget.value = '';
        }}
      />
      <button type="button" className="staff-upload" disabled={busy || reading} onClick={() => fileInput.current?.click()}>
        {reading ? <LoaderCircle className="animate-spin" size={24} /> : <Upload size={24} />}
        <strong>{reading ? '正在读取并校验…' : fileName || '点击选择导入文件'}</strong>
        <small>{fileName ? '点击可重新选择文件' : '从本地选择 .xlsx、.xls 或 .csv 文件'}</small>
      </button>
      {error && <div className="staff-form-error" role="alert"><CircleAlert size={15} />{error}</div>}
      {plan && (
        <div className="staff-import-preview" aria-label="导入预览">
          <header>
            <h3>校验预览</h3>
            <span className={plan.valid ? 'valid' : 'invalid'}>{plan.valid ? '校验通过，可以导入' : '存在错误，请修正文件后重试'}</span>
          </header>
          <div className="staff-import-counts">
            <span>合计<strong>{plan.summary.totalRows}</strong></span>
            <span className="create">新增<strong>{plan.summary.create}</strong></span>
            <span className="update">更新<strong>{plan.summary.update}</strong></span>
            <span>不变<strong>{plan.summary.unchanged}</strong></span>
            <span className={plan.summary.errors ? 'errors' : ''}>错误<strong>{plan.summary.errors}</strong></span>
          </div>
          {plan.errors.length > 0 && (
            <ul className="staff-import-errors">
              {plan.errors.slice(0, 30).map((item, index) => (
                <li key={`${item.row}-${index}`}><CircleAlert size={13} />第 {item.row} 行{item.employeeNo ? `（${item.employeeNo}）` : ''}：{staffMessage(item.message)}</li>
              ))}
              {plan.errors.length > 30 && <li>还有 {plan.errors.length - 30} 条错误未展示</li>}
            </ul>
          )}
          {plan.items.length > 0 && (
            <>
              <div className="data-table-wrap staff-import-table-wrap">
                <table className="data-table staff-import-table">
                  <thead><tr><th>行</th><th>处理</th><th>姓名</th><th>工号</th><th>制程/区域</th><th>账号匹配</th></tr></thead>
                  <tbody>
                    {plan.items.slice(0, 50).map((item) => (
                      <tr key={item.row}>
                        <td>{item.row}</td>
                        <td><span className={'staff-import-status ' + item.status}>{item.status === 'create' ? '新增' : item.status === 'update' ? '更新' : '不变'}</span></td>
                        <td>{item.name}</td>
                        <td>{item.employeeNo}</td>
                        <td>{item.processCode} / {item.regionCode}</td>
                        <td>{item.matchedAccount ? `${item.matchedAccount.nickname || item.matchedAccount.username} (@${item.matchedAccount.username})${item.willLink ? ' · 将自动关联' : ''}` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {plan.items.length > 50 && <p className="staff-field-hint">预览仅展示前 50 条，共 {plan.items.length} 条待校验记录。</p>}
            </>
          )}
        </div>
      )}
      <div className="staff-modal-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>取消</Button>
        <Button type="button" disabled={busy || reading || !plan?.valid || !rows.length} onClick={() => void commit()}>
          {busy && <LoaderCircle className="animate-spin" size={15} />}
          {plan?.valid ? `确认导入 ${rows.length} 条` : '确认导入'}
        </Button>
      </div>
    </StaffModal>
  );
}
