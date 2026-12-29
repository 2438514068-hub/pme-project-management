import { Fragment, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useGetIdentity } from '@refinedev/core';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { Link } from 'react-router';
import { Plus, Users, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button, State, CanAccess, useOpen } from './ui';
import { R, today, type Project, type Person, type Member } from './domain';
import { useRecords } from './data';
import { ProjectMemberships } from './ProjectMemberships';
import { TaskFilterPanel } from './TaskFilterPanel';
import { parseTaskFilter, serializeTaskFilter, type TaskFilterFieldDefinition, type TaskFilterRule } from './task-query';
import { ListSortPanel } from './ListSortPanel';
import { parseListSort, serializeListSort, sortLoadedRecords, type SortField } from './list-sort';
import { useListPreferences } from './list-preferences-api';
import { DisplayFieldsPanel } from './DisplayFieldsPanel';
import { useDisplayFields } from './display-preferences-api';
import { defaultDisplayFields, type DisplayField } from './display-fields';
import { parseGrouping, serializeGrouping, groupScalar, type RecordGroup, type RecordGroupField } from './record-grouping';
import { useRecordGrouping, RecordGroupSummary, RecordGroupToggle } from './RecordGrouping';
import './stakeholders.css';
import { SearchSelect } from './SearchSelect';

type Details = { name:string; employeeNo:string; department:string; process:string; region:string; category:string; role:string; duty:string; expectation:string; remark:string };
type ItemLink = { id:string; name:string };
type Row = Details & { id:string; roles:string[]; tasks:ItemLink[]; milestones:ItemLink[]; automatic:boolean; manual:boolean };
type Result = { rows:Row[]; canEdit:boolean };
const categories = ['内部人员','跨部门人员','外部人员'];
const columns: DisplayField[] = [
  {key:'name',label:'姓名',locked:true}, {key:'employeeNo',label:'工号',defaultVisible:true},
  {key:'department',label:'部门或单位',defaultVisible:true}, {key:'process',label:'制程',defaultVisible:true},
  {key:'region',label:'区域',defaultVisible:true}, {key:'category',label:'干系人类别',defaultVisible:true},
  {key:'roles',label:'项目角色',defaultVisible:true}, {key:'tasks',label:'关联任务',defaultVisible:true},
  {key:'milestones',label:'关联里程碑',defaultVisible:true}, {key:'duty',label:'项目职责',defaultVisible:true},
  {key:'expectation',label:'核心诉求'}, {key:'remark',label:'备注'},
];
const definitions: TaskFilterFieldDefinition[] = columns.map(c=>({key:c.key as TaskFilterFieldDefinition['key'],label:c.label,kind:'text',queryField:c.key}));
const allowed = new Set(definitions.map(f=>f.key));
const sortFields: SortField[] = columns.map(c=>({field:c.key,label:c.label,kind:'text'}));
function scalar(row: Row, field: string) {
  if (field==='tasks' || field==='milestones') return row[field].map(x=>x.name).join('、');
  if (field==='roles') return row.roles.join('、');
  return String(row[field as keyof Details] || '');
}
const groupFields: RecordGroupField<Row>[] = sortFields.map(f=>({...f,value:row=>groupScalar(scalar(row,f.field))}));
function matches(row: Row, rule: TaskFilterRule) {
  const value=scalar(row,rule.field).toLocaleLowerCase(), expected=String(rule.value??'').toLocaleLowerCase();
  switch(rule.operator) {
    case 'contains': return value.includes(expected);
    case 'eq': return value===expected;
    case 'ne': return value!==expected;
    case 'startsWith': return value.startsWith(expected);
    case 'endsWith': return value.endsWith(expected);
    case 'null': return !value;
    case 'nnull': return Boolean(value);
    default: return false;
  }
}
const blank: Details={name:'',employeeNo:'',department:'',process:'',region:'',category:'内部人员',role:'',duty:'',expectation:'',remark:''};

export function useStakeholderAccess(projectId: Project['id'] | undefined) {
  const {data:identity}=useGetIdentity<Person>();
  return useQuery({ queryKey:['stakeholder-access',String(identity?.id||''),String(projectId||'')], enabled:Boolean(identity?.id && projectId), retry:false, refetchOnWindowFocus:'always', queryFn:()=>nocobaseClient.action<{canEdit:boolean}>('spm_stakeholders','access',{method:'POST',body:{projectId:String(projectId)}}) });
}

export function Stakeholders({project}: {project:Project}) {
  const {data:identity}=useGetIdentity<Person>();
  const client=useQueryClient();
  const key=['project-app','stakeholders',String(identity?.id||''),String(project.id)];
  const call=(action:string,body:object={})=>nocobaseClient.action<Result>('spm_stakeholders',action,{method:'POST',body:{projectId:String(project.id),...body}});
  const query=useQuery({queryKey:key,queryFn:()=>call('list'),enabled:Boolean(identity?.id),retry:false,refetchOnWindowFocus:'always',refetchInterval:15000});
  const pref=useListPreferences('stakeholders','stakeholderFilter','stakeholderSort');
  const display=useDisplayFields('stakeholders',columns);
  const filter=parseTaskFilter(pref.filter,allowed,definitions).state;
  const sort=parseListSort(pref.sort,sortFields).rules;
  const group=parseGrouping(pref.group,sortFields).rules;
  const open=useOpen();
  const membership=useRecords<Member>(R.members,{scope:'record',allPages:true,size:200,filters:[{field:'project_id',operator:'eq',value:project.id}]});
  const [memberRecords,setMemberRecords]=useState<string|null|undefined>(undefined);
  const memberRows=membership.data?.data||[];
  const rows=(query.data?.rows||[]).map(row=>{
    const memberRoles=memberRows.filter(m=>'u:'+m.employee_id===row.id && (!m.leave_date||m.leave_date>today())).map(m=>m.role_type==='manager'?'项目经理':m.role_type==='viewer'?'观察者（只读）':'项目成员');
    return {...row,roles:[...new Set([...row.roles,...memberRoles])]};
  });
  const filtered=rows.filter(row=>!filter.rules.length||filter.rules.slice(1).reduce((result,rule)=> (rule.join||(filter.match==='any'?'or':'and'))==='or' ? result||matches(row,rule) : result&&matches(row,rule),matches(row,filter.rules[0])));
  const sorted=sortLoadedRecords(filtered.map(row=>({...Object.fromEntries(columns.map(c=>[c.key,scalar(row,c.key)])),id:row.id,row})),sort).map(x=>x.row);
  const grouping=useRecordGrouping(sorted,group,groupFields,'',String(project.id));
  const [editing,setEditing]=useState<Row|null|undefined>(undefined);
  const [draft,setDraft]=useState<Details>(blank);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const start=(row:Row|null)=>{setEditing(row);setDraft(row?Object.fromEntries(Object.keys(blank).map(k=>[k,row[k as keyof Details]])) as Details:{...blank});setError('');};
  async function mutate(action:string, row?:Row) {
    setBusy(true);setError('');
    try {
      const result=await call(action,{...(row?{id:row.id}:{}),...(action==='save'?{details:draft}:{})});
      await client.cancelQueries({queryKey:key});client.setQueryData(key,result);setEditing(undefined);toast.success('干系人已更新');
    } catch(e) {setError(e instanceof Error?e.message:'保存失败');toast.error('操作失败，请检查输入与权限');}
    finally {setBusy(false);}
  }
  const visible=display.visible;
  const canEdit=query.data?.canEdit===true;
  const hasMembershipActions=memberRows.length>0;
  const showActions=canEdit||hasMembershipActions;
  const cell=(row:Row,field:string)=>{
    if(field==='roles')return <div className="stakeholder-tags">{row.roles.map(role=><span key={role}>{role}</span>)}</div>;
    if(field==='tasks'||field==='milestones')return <div className="stakeholder-links">{row[field].map(item=><Link key={item.id} to={field==='tasks'?'/projects/'+project.id+'/task/show/'+item.id+'?tab=tasks':'/projects/'+project.id+'?tab=tasks#milestone-'+item.id}>{item.name}</Link>)}</div>;
    return scalar(row,field)||'—';
  };
  const renderRow=(row:Row)=><tr key={row.id}>{visible.map(field=><td key={field}>{cell(row,field)}</td>)}{showActions&&<td><div className="stakeholder-row-actions">{canEdit&&<button className="work-link" onClick={()=>start(row)}>编辑</button>}{memberRows.some(m=>'u:'+m.employee_id===row.id)&&<CanAccess resource={R.members} action="list"><button className="work-link" onClick={()=>setMemberRecords(row.id.slice(2))}>成员记录</button></CanAccess>}</div></td>}</tr>;
  const renderGroup=(items:RecordGroup<Row>[],depth=0):React.ReactNode=>items.map(g=><Fragment key={g.key}><tr className="task-group-row"><td colSpan={visible.length+Number(showActions)}><RecordGroupToggle group={g} depth={depth} expanded={!grouping.collapsed.has(g.key)} onToggle={()=>grouping.toggle(g.key)}/></td></tr>{!grouping.collapsed.has(g.key)&&(g.children.length?renderGroup(g.children,depth+1):g.records.map(renderRow))}</Fragment>);
  return <State loading={query.isLoading} error={query.error} retry={()=>void query.refetch()}>
    <section className="stakeholder-section">
      <div className="stakeholder-metrics">{['干系人总数',...categories].map((label,i)=><div className="panel stakeholder-metric" key={label}><span>{label}<Users size={17}/></span><strong>{i?rows.filter(row=>row.category===label).length:rows.length}</strong></div>)}</div>
      <section className="panel stakeholder-panel">
        <header className="stakeholder-heading"><div><h2>干系人管理</h2><p>自动汇总项目、任务及里程碑人员 · {filtered.length} 人 · {new Set(memberRows.filter(m=>!m.leave_date||m.leave_date>today()).map(m=>String(m.employee_id))).size} 名项目成员</p></div><div className="stakeholder-toolbar"><Button size="sm" variant="outline" onClick={()=>void query.refetch()}><RefreshCw size={14}/>刷新</Button><CanAccess resource={R.members} action="list"><Button size="sm" variant="outline" onClick={()=>setMemberRecords(null)}>成员记录</Button></CanAccess><CanAccess resource={R.projects} action="update" id={project.id}><CanAccess resource={R.members} action="create"><Button size="sm" variant="outline" onClick={()=>open('member/create?tab=stakeholders')}><Plus size={15}/>添加项目成员</Button></CanAccess></CanAccess>{canEdit&&<Button size="sm" onClick={()=>start(null)}><Plus size={15}/>添加干系人</Button>}</div></header>
        <div className="stakeholder-toolbar stakeholder-filter-toolbar">
          <TaskFilterPanel definitions={definitions} allowedFields={allowed} state={filter} disabled={!pref.ready||pref.saving} onChange={state=>pref.save({filter:serializeTaskFilter(state,allowed,definitions)})}/>
          <ListSortPanel schedule={false} fields={sortFields} rules={sort} disabled={!pref.ready||pref.saving} onChange={rules=>pref.save({sort:serializeListSort(rules,sortFields)||null})}/>
          <ListSortPanel mode="group" groupNoun="干系人" fields={sortFields} rules={group} disabled={!pref.ready||pref.saving} onChange={rules=>pref.save({group:serializeGrouping(rules,sortFields)})}/>
          <DisplayFieldsPanel fields={columns} visible={visible} onChange={display.save} disabled={!display.ready} syncError={display.error} onRetry={display.retry}/>
          <Button size="sm" variant="ghost" disabled={!pref.ready||!display.ready||pref.saving} onClick={async()=>{await pref.save({filter:null,sort:null,group:null});await display.save(defaultDisplayFields(columns));}}>恢复默认</Button>
          {pref.error&&<Button size="sm" variant="outline" onClick={pref.retry}>重试配置同步</Button>}
        </div>
        {group.length>0&&<RecordGroupSummary labels={group.map(g=>columns.find(c=>c.key===g.field)?.label||g.field)} groupCount={grouping.groups.length} recordCount={filtered.length} noun="干系人" expandAll={grouping.expandAll} collapseAll={grouping.collapseAll}/>}
        <div className="stakeholder-table-wrap"><table className="stakeholder-table"><thead><tr>{visible.map(field=><th key={field}>{columns.find(c=>c.key===field)?.label}</th>)}{showActions&&<th>操作</th>}</tr></thead><tbody>{group.length?renderGroup(grouping.groups):sorted.map(renderRow)}{!sorted.length&&<tr><td colSpan={visible.length+Number(showActions)} className="stakeholder-empty">暂无符合条件的干系人</td></tr>}</tbody></table></div>
      </section>
    </section>
    {memberRecords!==undefined&&<CanAccess resource={R.members} action="list"><ProjectMemberships project={project} employeeId={memberRecords} onClose={()=>setMemberRecords(undefined)}/></CanAccess>}
    <Dialog open={editing!==undefined} onOpenChange={open=>{if(!open&&!busy)setEditing(undefined);}}>
      <DialogContent className="stakeholder-dialog sm:max-w-xl">
        <DialogTitle>{editing?'编辑干系人':'添加干系人'}</DialogTitle>
        <DialogDescription>已有系统人员可填写准确工号自动关联，关联人员的基本信息由人员档案更新。</DialogDescription>
        <form onSubmit={e=>{e.preventDefault();void mutate('save',editing||undefined);}}>
          <div className="stakeholder-form">
            {(['name','employeeNo','department','process','region','category','role','duty','expectation','remark'] as const).map(field=><label key={field} className={['duty','expectation','remark'].includes(field)?'wide':''}>{field==='role'?'补充项目角色':columns.find(c=>c.key===field)?.label}
              {field==='category'?<SearchSelect aria-label="干系人类别" disabled={Boolean(editing?.id.startsWith('u:'))} value={draft[field]} onChange={e=>setDraft({...draft,[field]:e.target.value})}>{categories.map(c=><option key={c}>{c}</option>)}</SearchSelect>:['duty','expectation','remark'].includes(field)?<textarea rows={2} value={draft[field]} maxLength={4000} onChange={e=>setDraft({...draft,[field]:e.target.value})}/>:<input value={draft[field]} maxLength={200} disabled={Boolean(editing?.id.startsWith('u:'))&&['name','employeeNo','process','region'].includes(field)} onChange={e=>setDraft({...draft,[field]:e.target.value})}/>}
            </label>)}
          </div>
          {error&&<p className="form-error" role="alert">{error}</p>}
          <div className="stakeholder-toolbar stakeholder-footer">{editing?.manual&&!editing.automatic&&<Button type="button" variant="outline" disabled={busy} onClick={()=>{if(window.confirm('确定移除该干系人？'))void mutate('remove',editing);}}>移除</Button>}<Button type="button" variant="outline" disabled={busy} onClick={()=>setEditing(undefined)}>取消</Button><Button type="submit" disabled={busy}>{busy?'保存中…':'保存'}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </State>;
}
