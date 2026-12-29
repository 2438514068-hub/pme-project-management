import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useGetIdentity } from '@refinedev/core';
import { ClipboardCheck, ListTodo, Clock, AlertCircle, Plus, RefreshCw, ArrowUpRight, Bell, Layers } from 'lucide-react';
import { useStaffMe } from './staff-api';
import { dispatchAction, type DispatchState } from './dispatch-api';
import type { TaskApprovalCase, MilestoneRequest } from './workflow-api';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { useRecords } from './data';
import { assignedTaskFilter } from './task-query';
import { R, type Task, type Milestone, today, dateLabel, effectiveTaskState, taskDisplayStates, milestoneStates, taskOverdue, milestoneOverdue, taskProgressLabel } from './domain';
import { ProjectDialog, TaskDialog, type ProjectAction } from './Dispatch';
import './workbench.css';
import { SearchSelect } from './SearchSelect';

type Item = { key: string; kind: string; title: string; context: string; date?: string; status: string; to: string; overdue?: boolean; progress?: string };
type Tab = 'todo' | 'approval' | 'initiated' | 'done' | 'overdue' | 'today';
const flowStatus = (status: string) => ({ pending: '待审批', approved: '已通过', rejected: '已驳回', withdrawn: '已撤回' }[status] || status);

export default function Workbench() {
  const identity = useGetIdentity<{ id: string | number; nickname?: string }>();
  const me = String(identity.data?.id || '');
  const staff = useStaffMe();
  const active = Boolean(staff.data?.profile?.active && staff.data.profile.userId);
  const summary = useQuery({queryKey:['workbench','state'], enabled:active, queryFn:()=>nocobaseClient.action<{dispatch:DispatchState;taskFlows:{rows:TaskApprovalCase[]};milestoneFlows:{rows:MilestoneRequest[]}}>('spm_workbench','state',{method:'POST',body:{}}),retry:false,refetchInterval:30000});
  const notifications = useQuery({queryKey:['project-notifications','workbench'],enabled:active,queryFn:()=>nocobaseClient.action<{messages:{id:string;title:string;status:string;options?:{url?:string}}[]}>('myInAppMessages','list',{query:{page:1,pageSize:4}}),retry:false,refetchInterval:30000});
  const tasks = useRecords<Task>(R.tasks, { enabled: active, allPages: true, size: 200, filters: [...assignedTaskFilter(me), {field:'task_status',operator:'nin',value:['completed','cancelled']}], appends:['project'],sort:'due_date' });
  const milestones = useRecords<Milestone>(R.milestones, { enabled: active, allPages: true, size: 200, filters: [{field:'owner_id',operator:'eq',value:me},{field:'status',operator:'nin',value:['completed','cancelled']}], appends:['project'],sort:'planned_finish_date' });
  const qc = useQueryClient();
  const [params,setParams] = useSearchParams();
  const tab = (['todo','approval','initiated','done','overdue','today'].includes(params.get('tab') || '') ? params.get('tab') : 'todo') as Tab;
  const [search,setSearch] = useState('');
  const [kind,setKind] = useState('');
  const [page,setPage] = useState(1);
  const [projectAction,setProjectAction] = useState<ProjectAction|null>(null);
  const [taskOpen,setTaskOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const state = summary.data?.dispatch;
  const own: Item[] = (tasks.data?.data || []).map(t=>({key:'task-'+t.id,kind:'任务',title:t.task_name,context:t.project?.project_name||'—',date:t.due_date,status:taskDisplayStates[effectiveTaskState(t)],to:'/tasks/show/'+t.id,overdue:taskOverdue(t),progress:taskProgressLabel(t)}));
  own.push(...(milestones.data?.data || []).map(m=>({key:'ms-'+m.id,kind:'里程碑',title:m.milestone_name,context:m.project?.project_name||'—',date:m.planned_finish_date,status:milestoneStates[m.status as keyof typeof milestoneStates]||m.status,to:'/projects/'+m.project_id+'?tab=tasks#milestone-'+m.id,overdue:milestoneOverdue(m)})));
  const approvals: Item[] = [], initiated: Item[] = [], done: Item[] = [];
  for(const r of state?.requests || []){
    const item: Item={key:'req-'+r.id,kind:'项目承接',title:String(r.requestedData?.project_name||r.requestNo),context:r.requestNo,date:r.createdAt,status:flowStatus(r.status),to:'/dispatch?tab=projects&request='+r.id};
    if(r.canDecide) approvals.push(item);
    if(String(r.applicantId)===me) initiated.push(item);
    if(String(r.decidedById)===me&&['approved','rejected'].includes(r.status)) done.push(item);
  }
  for(const r of summary.data?.taskFlows.rows || []){
    const item: Item={key:'flow-'+r.id,kind:r.kind==='completion'?'任务结束':'任务变更',title:r.taskName||r.caseNo,context:r.projectName||r.caseNo,date:r.createdAt,status:flowStatus(r.status),to:'/workflows?case='+r.id};
    if(r.status==='pending'&&r.todoNodeIds?.length) approvals.push(item); if(r.status==='pending'&&r.nodes?.some(n=>n.canRecover)) approvals.push({...item,key:item.key+'-recovery',kind:'审批恢复',status:'审批人失效待恢复'});
    if(String(r.applicantId)===me) initiated.push(item);
    if(r.nodes?.some(n=>String(n.assigneeId)===me&&(n.status==='approved'||n.status==='rejected'))) done.push(item);
  }
  for(const r of summary.data?.milestoneFlows.rows||[]){
    const item: Item={key:'mf-'+r.id,kind:'里程碑修改',title:r.milestoneName||r.requestNo,context:r.projectName||r.requestNo,date:r.createdAt,status:flowStatus(r.status),to:'/workflows?section=milestone&request='+r.id};
    if(r.todo&&r.status==='pending') approvals.push(item); if(r.canRecover&&r.status==='pending') approvals.push({...item,key:item.key+'-recovery',kind:'审批恢复',status:'审批人失效待恢复'});
    if(String(r.applicantId)===me) initiated.push(item);
    if(String(r.approverId)===me&&['approved','rejected'].includes(r.status)) done.push(item);
  }
  const all=[...approvals,...own].sort((a,b)=>Number(Boolean(b.overdue))-Number(Boolean(a.overdue))||(a.date||'9999').localeCompare(b.date||'9999'));
  const overdue=own.filter(i=>i.overdue);
  const due=own.filter(i=>i.date?.slice(0,10)===today());
  const tabs={todo:all,approval:approvals,initiated,done,overdue,today:due};
  const filtered=tabs[tab].filter(i=>(!kind||i.kind===kind)&&(!search||[i.title,i.context,i.status].join(' ').toLowerCase().includes(search.toLowerCase())));
  const select=(next:Tab)=>{setParams({tab:next});setPage(1);setKind('');};
  const refresh=async()=>{await Promise.all([qc.invalidateQueries({queryKey:['workbench']}),qc.invalidateQueries({queryKey:['dispatch']}),qc.invalidateQueries({queryKey:['workflow']}),qc.invalidateQueries({queryKey:['project-app']}),qc.invalidateQueries({queryKey:['project-notifications']})]);};
  const run=async(action:string,input:Record<string,unknown>,message:string)=>{setBusy(true);try{await dispatchAction(action,input);setNotice(message);setProjectAction(null);setTaskOpen(false);await refresh();}finally{setBusy(false);}};
  const canTask=state?.projects.some(p=>state.canManageProjects||p.isOwner||p.isMember);
  const loading=staff.isLoading||active&&(summary.isLoading||tasks.isLoading||milestones.isLoading);
  const error=staff.error||summary.error||tasks.error||milestones.error;
  return <main className="wb">
    <header className="wb-header"><div><h1>待办中心</h1><p>{identity.data?.nickname||staff.data?.profile?.name||'您好'} · 管理您的工作事项与审批</p></div><button className="wb-button" onClick={()=>void refresh()}><RefreshCw size={16}/>刷新</button></header>
    {!active&&!staff.isLoading?<section className="wb-panel wb-empty"><h2>当前账号尚无有效业务权限</h2><p>请联系管理员绑定并启用人员档案。</p>{staff.data?.canManageStaff&&<Link to="/staff-permissions">前往人员权限 <ArrowUpRight size={14}/></Link>}</section>:<>
    <div className="wb-metrics">{([{label:'我的待办',count:all.length,icon:ListTodo,target:'todo'},{label:'待我审批',count:approvals.length,icon:ClipboardCheck,target:'approval'},{label:'今日到期',count:due.length,icon:Clock,target:'today'},{label:'已逾期',count:overdue.length,icon:AlertCircle,target:'overdue'}] as const).map((m,index)=><button key={m.label} className={'wb-metric wb-metric-'+index} onClick={()=>{select(m.target);if(index===2)setSearch('');}}><span>{m.label}<m.icon size={20}/></span><strong>{loading?'…':m.count}</strong><small>查看事项 <ArrowUpRight size={13}/></small></button>)}</div>
    <section className="wb-panel wb-quick"><h2>快捷操作</h2><div>{state?.canManageProjects?<button className="wb-button primary" onClick={()=>setProjectAction({mode:'assign'})}><Plus size={17}/>派发项目</button>:state?.canInitiateProject?<button className="wb-button primary" onClick={()=>setProjectAction({mode:'request'})}><Plus size={17}/>申请承接项目</button>:null}{canTask&&<button className="wb-button primary" onClick={()=>setTaskOpen(true)}><Plus size={17}/>派发任务</button>}<Link className="wb-button" to="/workflows"><ClipboardCheck size={16}/>流程中心</Link><Link className="wb-button" to="/projects"><Layers size={16}/>项目管理</Link><Link className="wb-button" to="/notifications"><Bell size={16}/>站内通知</Link></div></section>
    {notice&&<p className="wb-notice" role="status">{notice}</p>}{error&&<p className="wb-error" role="alert">部分事项读取失败，请刷新重试。</p>}
    <div className="wb-grid"><section className="wb-panel"><div className="wb-panel-head"><h2>我的工作事项</h2><div className="wb-filters"><input placeholder="搜索事项或项目" aria-label="搜索待办" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/><SearchSelect aria-label="事项类别" value={kind} onChange={e=>{setKind(e.target.value);setPage(1);}}><option value="">全部类别</option>{[...new Set(tabs[tab].map(i=>i.kind))].map(k=><option key={k}>{k}</option>)}</SearchSelect></div></div>
    <div className="wb-tabs">{([{id:'todo',label:'全部待办'},{id:'approval',label:'待我审批'},{id:'initiated',label:'我发起的'},{id:'done',label:'已处理'},{id:'overdue',label:'逾期'},{id:'today',label:'今日到期'}] as const).map(t=><button key={t.id} className={tab===t.id?'selected':''} onClick={()=>select(t.id)}>{t.label} <span>{tabs[t.id].length}</span></button>)}</div>
    {loading?<div className="wb-empty">正在加载待办…</div>:filtered.length===0?<div className="wb-empty">暂无符合条件的事项</div>:<div className="wb-list">{filtered.slice((page-1)*12,page*12).map(i=><Link className="wb-row" to={i.to} key={i.key}><div><small>{i.kind} · {i.context}</small><b>{i.title}</b></div><div><small>{dateLabel(i.date)}</small><span className={'wb-status '+(i.overdue?'late':'')}>{i.overdue?'已逾期':i.status}{i.progress?' · '+i.progress:''}</span></div><ArrowUpRight size={16}/></Link>)}</div>}
    {filtered.length>12&&<div className="wb-pagination"><button disabled={page===1} onClick={()=>setPage(page-1)}>上一页</button><span>{page} / {Math.ceil(filtered.length/12)}</span><button disabled={page*12>=filtered.length} onClick={()=>setPage(page+1)}>下一页</button></div>}</section>
    <aside className="wb-side"><section className="wb-panel"><div className="wb-panel-head"><h2>我负责的项目</h2><Link to="/projects">查看全部</Link></div>{state?.projects.filter(p=>p.isOwner&&!['completed','cancelled'].includes(p.projectStatus||'')).slice(0,6).map(p=><Link key={p.id} className="wb-project" to={'/projects/'+p.id}><b>{p.projectName}</b><small>{p.processCode} / {p.regionCode} · {dateLabel(p.plannedEndDate)}</small></Link>)}{!state?.projects.some(p=>p.isOwner)&&<p className="wb-empty">暂无负责项目</p>}</section><section className="wb-panel wb-notifications"><Bell size={22}/><h2>站内通知</h2><div className="wb-message-list">{(notifications.data?.messages||[]).map(m=><Link key={m.id} to="/notifications"><span className={m.status==="unread"?"wb-unread":""}>{m.status==="unread"?"● ":""}{m.title}</span></Link>)}{!notifications.data?.messages?.length&&<p>暂无最新通知</p>}</div><Link to="/notifications">查看通知 <ArrowUpRight size={14}/></Link></section></aside></div>
    </>}
    {state&&<><ProjectDialog state={state} action={projectAction} busy={busy} onClose={()=>setProjectAction(null)} onRun={run}/><TaskDialog state={state} open={taskOpen} busy={busy} onClose={()=>setTaskOpen(false)} onRun={run}/></>}
  </main>;
}





