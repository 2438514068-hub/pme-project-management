import { useMemo, useState } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { Link, useSearchParams } from 'react-router';
import { ArrowUpRight, CalendarCheck2, CalendarClock, ChartNoAxesCombined, CheckSquare2, CircleAlert, Layers, RefreshCw, ShieldCheck } from 'lucide-react';
import { useAclEvaluator } from '@nocobase/portal-sdk/acl';
import { AclPage } from '@/extensions/nocobase-acl';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useWorkspaceScope } from '@/workspace/workspace';
import { useRecords } from './data';
import { PageTitle, Section, State, Status } from './ui';
import { R, type Project, type Task, type Person, nameOf, projectStates, taskDisplayStates } from './domain';
import { scopedOverviewListLink } from './task-query';
import { parseOverviewMetricTab, taskDisplayStateKeys, type OverviewMetricTab } from './overview-metrics';
import { advanceDay, dashboardRecords, dashboardStats, deliveryClass, dimensionDelivery, monthlyDelivery, periodDelivery, plannedInRange, validDateRange, personnelDelivery, rateLabel, calendarPeriod, periodLabels, type DashboardRecord, type PersonnelAttribution } from './dashboard-metrics';
import { useBusinessDay } from './use-business-day';
import { useStaffMe } from './staff-api';
import { DashboardPeriodControls, selectedDateRange, type PeriodSelection } from './DashboardPeriodControls';
import { DashboardPersonnel } from './DashboardPersonnel';
import { DashboardRateChart, DashboardStatusChart, DashboardTrend } from './DashboardCharts';
import './dashboard.css';
import { SearchSelect } from './SearchSelect';

const stateColors: Record<string, string> = {
  todo: '#94a3b8', in_progress: '#5275d9', overdue: '#e0645a', completed: '#16866d', cancelled: '#a28bbb',
};

type Detail = { title: string; ids: string[]; context: string };
type Metric = { title: string; value: string | number; note: string; icon: typeof Layers; tone: string; to?: string; records: DashboardRecord[] };

function Dashboard({ kind, day, period, onPeriodChange }: { kind: OverviewMetricTab; day: string; period: PeriodSelection; onPeriodChange: (period: PeriodSelection) => void }) {
  const projects = kind === 'projects';
  const noun = projects ? '项目' : '任务';
  const resource = projects ? R.projects : R.tasks;
  const scope = useWorkspaceScope();
  const can = useAclEvaluator();
  const read = (field: string) => can({ resource, action: 'list', field });
  const identity = useGetIdentity<Person>();
  const staff = useStaffMe();
  const profile = staff.data?.profile && staff.data.profile.userId === String(identity.data?.id ?? '') ? staff.data.profile : null;
  const activeProfile = profile?.active ? profile : null;
  const managerial = Boolean(activeProfile && (activeProfile.adminRole || activeProfile.processSenior || activeProfile.regionSenior));
  const ownerField = projects ? 'project_owner_id' : 'task_owner_id';
  const ownerRelation = projects ? 'project_owner' : 'task_owner';
  const readNickname = can({ resource: 'users', action: 'list', field: 'nickname' });
  const readUsername = can({ resource: 'users', action: 'list', field: 'username' });
  const readablePersonName = readNickname || readUsername;
  const canPersonnel = managerial && read(ownerField) && readablePersonName;
  const canDeputy = canPersonnel && !projects && read('deputy_owner_id');
  const roleLabel = !activeProfile ? (staff.isLoading || identity.isLoading ? '权限加载中' : '无有效业务身份') : activeProfile.adminRole === 'manager' ? '经理' : activeProfile.adminRole === 'pmo' ? 'PMO' : activeProfile.processSenior && activeProfile.regionSenior ? '制程及区域资深' : activeProfile.processSenior ? '制程资深' : activeProfile.regionSenior ? '区域资深' : '普通人员';
  const authorizedScope = !activeProfile ? '无业务授权' : activeProfile.adminRole ? '全业务范围' : activeProfile.processSenior ? activeProfile.processCode + ' 制程及本人关联项目、任务' : activeProfile.regionSenior ? activeProfile.processCode + ' / ' + activeProfile.regionCode + ' 区域及本人关联项目、任务' : '本人负责及关联项目、负责项目内任务、本人主副手任务';
  const range = selectedDateRange(period);
  const validRange = !range || validDateRange(range);
  const statusField = projects ? 'project_status' : 'task_status';
  const plannedField = projects ? 'planned_end_date' : 'due_date';
  const actualField = projects ? 'actual_end_date' : 'completed_date';
  const canAnalyze = read(statusField) && read(plannedField);
  const canMeasure = read(actualField);
  const canProcess = read('process_code');
  const canRegion = read('region_code');
  const canArchive = projects && read('archived');
  const fields = ['id', projects ? 'project_name' : 'task_name', statusField, plannedField, actualField, 'process_code', 'region_code', ...(projects ? ['archived'] : []), ...(canPersonnel ? [ownerField] : []), ...(canDeputy ? ['deputy_owner_id'] : [])].filter(field => field === 'id' || read(field));
  const query = useRecords<Project | Task>(resource, { allPages: true, size: 200, sort: 'id', fields, appends: canPersonnel ? [ownerRelation, ...(canDeputy ? ['deputy_owner'] : [])] : undefined, enabled: canAnalyze });
  const [process, setProcess] = useState('');
  const [region, setRegion] = useState('');
  const [archive, setArchive] = useState('current');
  const [months, setMonths] = useState(6);
  const [person, setPerson] = useState('');
  const [attribution, setAttribution] = useState<PersonnelAttribution>('owner');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [dimension, setDimension] = useState<'process' | 'region'>('process');
  const records = useMemo(() => dashboardRecords(kind, query.data?.data || [], day, { nickname: canPersonnel && readNickname, username: canPersonnel && readUsername }), [kind, query.data, day, canPersonnel, readNickname, readUsername]);
  const archiveRows = records.filter(row => !canArchive || archive === 'all' || row.archived === (archive === 'archived'));
  const processes = [...new Set(archiveRows.map(row => row.process))].sort();
  const regions = [...new Set(archiveRows.map(row => row.region))].sort();
  const dimensionRows = archiveRows.filter(row => (!canProcess || !process || row.process === process) && (!canRegion || !region || row.region === region));
  const periodRows = plannedInRange(dimensionRows, range);
  const effectiveAttribution = canDeputy ? attribution : 'owner';
  const attributionLabel = effectiveAttribution === 'deputy' ? '副手' : '负责人';
  const groups = canPersonnel ? personnelDelivery(periodRows, effectiveAttribution, day) : [];
  const selectedPerson = canPersonnel ? person : '';
  const selectedGroup = groups.find(group => group.id === selectedPerson);
  const rows = selectedPerson ? selectedGroup?.records || [] : periodRows;
  const detailContext = JSON.stringify([identity.data?.id, activeProfile?.adminRole, activeProfile?.processCode, activeProfile?.regionCode, activeProfile?.processSenior, activeProfile?.regionSenior, canPersonnel, kind, range, scope, process, region, archive, effectiveAttribution, selectedPerson]);
  const activeDetail = detail?.context === detailContext && !query.isError && !query.isFetching ? detail : null;
  const allowedDetails = new Map(rows.map(row => [row.id, row]));
  const detailRows = activeDetail?.ids.flatMap(id => allowedDetails.has(id) ? [allowedDetails.get(id)!] : []) || [];
  const stats = dashboardStats(rows, day);
  const trend = range ? periodDelivery(rows, range, day) : monthlyDelivery(rows, day, months);
  const selectedDimension = canProcess && (dimension === 'process' || !canRegion) ? 'process' : 'region';
  const breakdown = dimensionDelivery(rows, selectedDimension, day);
  const upcoming = rows.filter(row => deliveryClass(row, day) === 'open' && row.planned && row.planned >= (projects ? day : advanceDay(day, 1)) && row.planned <= advanceDay(day, projects ? 14 : 7));
  const dueToday = rows.filter(row => deliveryClass(row, day) === 'open' && row.planned === day);
  const overdue = rows.filter(row => row.state === 'overdue').sort((a, b) => (a.planned || '').localeCompare(b.planned || ''));
  const completed = rows.filter(row => row.state === 'completed');
  const active = rows.filter(row => row.state === 'todo' || row.state === 'in_progress');
  const measured = completed.filter(row => ['onTime', 'late'].includes(deliveryClass(row, day)));
  const filtered = Boolean(range || selectedPerson || process || region || (projects && archive !== 'current'));
  const listLink = (path: string) => scopedOverviewListLink(path, scope);
  const showDetail = (title: string, records: DashboardRecord[]) => { setDetailPage(1); setDetail({ title, ids: records.map(row => row.id), context: detailContext }); };
  const recordLink = (row: DashboardRecord) => projects ? '/projects/' + row.id : '/tasks/show/' + row.id;
  const label = projects ? projectStates : taskDisplayStates;
  const metrics: Metric[] = [
    { title: projects ? '在办项目' : '任务总数', value: projects ? active.length : stats.total, note: projects ? '待开始及进行中 · 全部 ' + stats.total : '当前统计范围内的全部任务', icon: Layers, tone: 'blue', to: projects ? '/projects?group=active' : '/tasks', records: projects ? active : rows },
    { title: '已逾期' + noun, value: stats.states.overdue, note: '未完成 · 逾期率 ' + rateLabel(stats.overdueRate), icon: CircleAlert, tone: 'red', to: projects ? '/projects?status=overdue' : '/tasks?due=overdue', records: overdue },
    { title: projects ? '近期预计验收' : '未来 7 天到期', value: upcoming.length, note: projects ? '今日起至未来 14 天' : '明天起至第 7 天', icon: CalendarClock, tone: 'amber', to: projects ? '/projects?due=next14' : '/tasks?due=next7', records: upcoming },
    { title: '今日到期', value: dueToday.length, note: '计划今日完成，尚未结束', icon: CalendarCheck2, tone: 'purple', to: projects ? undefined : '/tasks?due=today', records: dueToday },
  ];
  const clearFilters = () => { setProcess(''); setRegion(''); setArchive('current'); setPerson(''); onPeriodChange({ ...period, kind: 'all' }); };
  const riskRows = [...overdue, ...dueToday, ...upcoming.filter(row => row.planned !== day).sort((a, b) => (a.planned || '').localeCompare(b.planned || ''))];
  const renderMetric = (metric: Metric) => {
    const content = <><div><span>{metric.title}</span><metric.icon size={18} /></div><strong>{metric.value}</strong><small>{metric.note}</small><ArrowUpRight size={15} className="metric-arrow" /></>;
    return metric.to && !filtered
      ? <Link className={'metric dashboard-metric tone-' + metric.tone} to={listLink(metric.to)} key={metric.title}>{content}</Link>
      : <button type="button" className={'metric dashboard-metric tone-' + metric.tone} key={metric.title} onClick={() => showDetail(metric.title, metric.records)}>{content}</button>;
  };
  return <>
    <div className="dashboard-access-summary" aria-label="当前查看范围">
      <div className="dashboard-access-identity"><span className="dashboard-access-icon"><ShieldCheck size={20} /></span><div><strong>{activeProfile?.name || (identity.data ? nameOf(identity.data) : '当前账号')}</strong><span>{roleLabel}{activeProfile && ' · ' + activeProfile.processCode + '/' + activeProfile.regionCode}</span></div></div>
      <div className="dashboard-access-authority"><small>授权范围</small><strong>{authorizedScope}</strong></div>
      <div className="dashboard-access-current"><small>当前查看范围</small><strong>{scope.processCode || '全部授权制程'} · {scope.regionCode || '全部授权区域'}{!projects && process ? ' · 任务制程 ' + process : ''}{!projects && region ? ' · 任务区域 ' + region : ''}</strong><span>{selectedPerson ? selectedGroup?.label || '所选人员（当前无记录）' : '全部授权记录'} · {projects && canArchive ? (archive === 'all' ? '含归档' : archive === 'archived' ? '仅已归档' : '未归档') + ' · ' : ''}{range && validRange ? '计划完成 ' + range.start + ' 至 ' + range.end : period.kind === 'all' ? '全部时间' : '日期未生效'}{query.data && validRange ? ' · ' + rows.length + ' 条' + noun : ''}</span></div>
    </div>
    <DashboardPeriodControls selection={period} day={day} onChange={onPeriodChange} />
    <div className="dashboard-filter">
      <div className="dashboard-filter-fields">
        {!projects && canProcess && <label>任务制程<SearchSelect aria-label="任务制程" value={process} onChange={e => setProcess(e.target.value)}><option value="">全部制程</option>{processes.map(value => <option key={value}>{value}</option>)}</SearchSelect></label>}
        {!projects && canRegion && <label>任务区域<SearchSelect aria-label="任务区域" value={region} onChange={e => setRegion(e.target.value)}><option value="">全部区域</option>{regions.map(value => <option key={value}>{value}</option>)}</SearchSelect></label>}
        {canArchive && <label>项目范围<SearchSelect aria-label="项目范围" value={archive} onChange={e => { setArchive(e.target.value); setProcess(''); setRegion(''); }}><option value="current">未归档项目</option><option value="all">全部项目（含归档）</option><option value="archived">已归档项目</option></SearchSelect></label>}
        {canPersonnel && <>{canDeputy && <label>人员归属<SearchSelect aria-label="人员归属" value={effectiveAttribution} onChange={e => { setAttribution(e.target.value as PersonnelAttribution); setPerson(''); }}><option value="owner">负责人</option><option value="deputy">副手</option></SearchSelect></label>}<label>查看人员<SearchSelect aria-label="查看人员" value={selectedPerson} onChange={e => setPerson(e.target.value)}><option value="">全部人员</option>{selectedPerson && !selectedGroup && <option value={selectedPerson}>所选人员（当前无记录）</option>}{groups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}</SearchSelect></label></>}
        {filtered && <button type="button" className="dashboard-clear" onClick={clearFilters}>清除筛选</button>}
      </div>
      <div className="dashboard-refresh"><span>统计日期 {day}</span><Button size="sm" variant="outline" disabled={query.isFetching || !canAnalyze} onClick={() => void Promise.all([staff.refetch(), query.refetch()])}><RefreshCw size={14} className={query.isFetching ? 'animate-spin' : ''} />刷新数据</Button></div>
    </div>
    {!validRange ? <div className="dashboard-empty">请选择有效统计日期后查看数据。</div> : !canAnalyze ? <div className="dashboard-empty">当前账号无法读取统计所需字段。</div> : <State loading={query.isLoading} error={query.error} retry={() => void query.refetch()}>
      <div className="dashboard-charts dashboard-rate-distribution">
        <Section title="交付完成情况">
          <div className="dashboard-rate-grid">
            <DashboardRateChart kind="completion" title={noun + '完成率'} count={stats.states.completed} total={stats.eligible}
              rate={stats.completionRate} note={'已完成 ' + stats.states.completed + ' / 有效 ' + stats.eligible}
              color="#16866d" onClick={() => showDetail(noun + '完成率', rows.filter(row => row.state !== 'cancelled'))} />
            <DashboardRateChart kind="onTime" title="按时完成率" count={canMeasure ? stats.delivery.onTime : 0} total={canMeasure ? stats.measured : 0}
              rate={canMeasure ? stats.onTimeRate : null} note={canMeasure ? '按时 ' + stats.delivery.onTime + ' / 可判定 ' + stats.measured : '实际完成日期不可读'}
              color="#287eb5" onClick={() => showDetail('按时完成率', measured)} />
          </div>
        </Section>
        <Section title={noun + '状态分布'}>
          <DashboardStatusChart total={stats.total} noun={noun}
            segments={taskDisplayStateKeys.map(state => ({ key:state, title:label[state], count:stats.states[state], color:stateColors[state] }))}
            onDetail={key => showDetail(label[key as keyof typeof label], rows.filter(row => row.state === key))} />
        </Section>
      </div>
      <div className="metric-grid dashboard-metrics" id="overview-metrics" aria-label={noun + '指标'}>{metrics.map(renderMetric)}</div>
      <Section title={noun + '交付趋势'} action={range ? <span className="dashboard-chart-period">{periodLabels[period.kind]} · 按计划到期分组</span> : <label className="dashboard-period">统计周期<SearchSelect aria-label="趋势统计周期" value={months} onChange={event => setMonths(Number(event.target.value))}><option value={6}>近 6 个月</option><option value={12}>近 12 个月</option></SearchSelect></label>}>
        <DashboardTrend trend={trend} rangeSelected={Boolean(range)} canMeasure={canMeasure} onDetail={showDetail} />
      </Section>
      {canPersonnel && <DashboardPersonnel groups={selectedPerson ? groups.filter(group => group.id === selectedPerson) : groups} selected={selectedPerson} day={day} canMeasure={canMeasure} noun={noun} attributionLabel={attributionLabel} onSelect={setPerson} onDetail={showDetail} />}
      <div className="dashboard-charts dashboard-lower">
        <Section title="交付质量分析">
          <div className="dashboard-quality-strip" role="img" aria-label={'已完成 ' + completed.length + ' 项，按时 ' + stats.delivery.onTime + '，超期 ' + stats.delivery.late + '，无法判定 ' + stats.delivery.unknown}>
            {(['onTime','late','unknown'] as const).map(key => stats.delivery[key] > 0 && <i key={key} className={'bar-' + key.toLowerCase()} style={{ flex: stats.delivery[key] }}>{stats.delivery[key] / completed.length >= .18 && <span>{rateLabel(stats.delivery[key] / completed.length * 100)}</span>}</i>)}
          </div>
          <div className="dashboard-quality">
            {([{ key: 'onTime', title: '按时完成', color: 'green' }, { key: 'late', title: '超期完成', color: 'red' }, { key: 'unknown', title: '无法判定', color: 'amber' }] as const).map(item => <button type="button" key={item.key} className={'dashboard-quality-item tone-' + item.color} onClick={() => showDetail(item.title, completed.filter(row => deliveryClass(row, day) === item.key))}><div><span><i />{item.title}</span><strong>{stats.delivery[item.key]} <small>项</small></strong></div><span className="dashboard-progress"><i style={{width:completed.length ? stats.delivery[item.key] / completed.length * 100 + '%' : '0%'}} /></span><small>{completed.length ? rateLabel(stats.delivery[item.key] / completed.length * 100) : '—'}</small></button>)}
          </div>
          <details className="dashboard-definition"><summary>指标口径</summary>{range && <p>所选时间按计划完成日期归属，缺少计划日期的记录不纳入；完成与逾期按当前状态统计，后续完成会更新历史周期指标。</p>}<p>完成率 = 已完成 ÷（总数 − 已取消）。按时完成率 = 实际完成日期不晚于计划日期的已完成记录 ÷ 两个日期均有效的已完成记录。日期缺失或实际日期在未来的记录归入无法判定。</p><p>逾期率 = 已逾期未结束 ÷ 全部未结束。无分母时显示 “—”。</p></details>
        </Section>
        {(canProcess || canRegion) && <Section title="交付维度对比" action={<div className="dashboard-segment">{canProcess && <button type="button" aria-pressed={selectedDimension === 'process'} onClick={() => setDimension('process')}>制程</button>}{canRegion && <button type="button" aria-pressed={selectedDimension === 'region'} onClick={() => setDimension('region')}>区域</button>}</div>}>
          {!breakdown.length ? <div className="dashboard-empty">暂无统计数据</div> : <div className="dashboard-compare"><div className="dashboard-compare-head"><span>{selectedDimension === 'process' ? '制程' : '区域'}</span><span>完成率</span><span>按时完成率</span></div>{breakdown.map(group => <button type="button" key={group.label} onClick={() => showDetail(group.label + ' · ' + noun, group.records)}><strong>{group.label}</strong><span className="dashboard-compare-value"><span><b>{rateLabel(group.stats.completionRate)}</b><small>{group.stats.states.completed}/{group.stats.eligible}</small></span><i className="dashboard-progress"><i style={{ width: (group.stats.completionRate || 0) + '%' }} /></i></span><span className="dashboard-compare-value dashboard-compare-ontime"><span><b>{canMeasure ? rateLabel(group.stats.onTimeRate) : '—'}</b><small>{canMeasure ? group.stats.delivery.onTime+'/'+group.stats.measured : '—'}</small></span><i className="dashboard-progress"><i style={{ width: (canMeasure ? group.stats.onTimeRate || 0 : 0) + '%' }} /></i></span></button>)}</div>}
        </Section>}
      </div>

      <Section title="交付风险明细" action={<button type="button" className="text-link" onClick={() => showDetail('交付风险明细', riskRows)}>全部 {riskRows.length} 项 <ArrowUpRight size={14} /></button>}>
        <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>{noun}名称</th><th>制程 / 区域</th><th>计划完成</th><th>当前状态</th><th>交付风险</th></tr></thead><tbody>{riskRows.slice(0, 8).map(row => <tr key={row.id}><td><Link to={recordLink(row)}>{row.name}</Link></td><td>{row.process} / {row.region}</td><td>{row.planned || '—'}</td><td><Status type={projects ? 'project' : 'task'} value={row.state} plannedEnd={row.planned || undefined} dueDate={row.planned || undefined} /></td><td><span className={row.state === 'overdue' ? 'dashboard-risk overdue' : 'dashboard-risk'}>{row.state === 'overdue' ? '已逾期' : row.planned === day ? '今日到期' : '近期到期'}</span></td></tr>)}</tbody></table>{!riskRows.length && <div className="dashboard-empty">当前范围内暂无交付风险</div>}</div>
      </Section>
    </State>}
    <Dialog open={Boolean(activeDetail)} onOpenChange={open => { if (!open) setDetail(null); }}>
      <DialogContent className="dashboard-detail">
        <DialogHeader><DialogTitle>{activeDetail?.title}</DialogTitle><DialogDescription>当前统计范围内的 {detailRows.length} 条授权记录，点击名称可查看详情。</DialogDescription></DialogHeader>
        <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>名称</th><th>计划完成</th><th>实际完成</th><th>状态</th><th>交付结果</th>{canPersonnel && <th>{attributionLabel}</th>}</tr></thead><tbody>{detailRows.slice((detailPage - 1) * 20, detailPage * 20).map(row => <tr key={row.id}><td><Link to={recordLink(row)}>{row.name}</Link></td><td>{row.planned || '—'}</td><td>{row.actual || '—'}</td><td>{label[row.state]}</td><td>{({ onTime: "按时完成", late: "超期完成", unknown: "无法判定", open: row.state === "overdue" ? "已逾期" : "未结束", cancelled: "已取消" })[deliveryClass(row, day)]}</td>{canPersonnel && <td>{(effectiveAttribution === "deputy" ? row.deputyName : row.ownerName) || "—"}</td>}</tr>)}</tbody></table>{!detailRows.length && <div className="dashboard-empty">暂无符合条件的记录</div>}</div>
        {detailRows.length > 20 && <div className="dashboard-detail-pager"><Button size="sm" variant="outline" disabled={detailPage === 1} onClick={() => setDetailPage(v => v - 1)}>上一页</Button><span>{detailPage} / {Math.ceil(detailRows.length / 20)}</span><Button size="sm" variant="outline" disabled={detailPage * 20 >= detailRows.length} onClick={() => setDetailPage(v => v + 1)}>下一页</Button></div>}
      </DialogContent>
    </Dialog>
  </>;
}

function Overview() {
  const [params, setParams] = useSearchParams();
  const kind = parseOverviewMetricTab(params.get('metrics'));
  const day = useBusinessDay();
  const [period, setPeriod] = useState<PeriodSelection>(() => ({ kind: 'all', anchor: day, custom: { start: calendarPeriod('month', day).start, end: day } }));
  const changeTab = (next: OverviewMetricTab) => setParams(current => {
    const updated = new URLSearchParams(current);
    if (next === 'tasks') updated.set('metrics', 'tasks'); else updated.delete('metrics');
    return updated;
  }, { replace: true });
  return <div className="dashboard-page">
    <PageTitle title="工作概况" subtitle="交付绩效、进度与风险分析"><Link className="dashboard-workbench" to="/workbench"><CheckSquare2 size={16} />待办中心<ArrowUpRight size={14} /></Link></PageTitle>
    <div className="dashboard-heading"><div className="metric-switch" role="group" aria-label="概览指标类型"><button type="button" aria-pressed={kind === 'projects'} aria-label="查看项目指标" onClick={() => changeTab('projects')}><Layers size={16} />项目看板</button><button type="button" aria-pressed={kind === 'tasks'} aria-label="查看任务指标" onClick={() => changeTab('tasks')}><ChartNoAxesCombined size={16} />任务看板</button></div><span className="dashboard-scope"><span />数据截至 {day}</span></div>
    <Dashboard key={kind} kind={kind} day={day} period={period} onPeriodChange={setPeriod} />
  </div>;
}
export default function OverviewPage() {
  return <AclPage allOf={[{ resource: R.projects, action: 'list' }]}><Overview /></AclPage>;
}
