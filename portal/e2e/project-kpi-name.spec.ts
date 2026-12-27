import {test,expect} from '@playwright/test';
import {loadPortalE2EEnvironment,requirePortalE2ECredentials} from './support';
test.use({actionTimeout:15_000,navigationTimeout:30_000});
const env=loadPortalE2EEnvironment(),credentials=requirePortalE2ECredentials(env),base=env.apiURL.replace(/\/api\/?$/,''),url=(app:string,path:string)=>base+'/x/'+app+path;
test('KPI支撑只选已有项目，无重复名称，执行项目改名同步所有贡献',async({page,request})=>{
 test.setTimeout(120_000);
 const login=await request.post(env.apiURL+'/auth:signIn',{data:{account:credentials.account,password:credentials.password}});expect(login.ok()).toBeTruthy();
 const headers={Authorization:'Bearer '+(await login.json()).data.token,'X-Role':'root','X-Portal':'rpswr'};
 const call=async(r:string,a:string,data?:object,params:Record<string,string|number>={})=>{const response=await request[data?'post':'get'](env.apiURL+'/'+r+':'+a,{headers,data,params});expect(response.ok(),r+':'+a+' '+response.status()).toBeTruthy();return (await response.json()).data;};
 const org=await call('departmentWorkspace','context'),department=org.departments.find((d:{title:string})=>d.title==='3DC'),group=org.groups.find((g:{title:string})=>g.title==='前沿'),matrix=(await call('rpsHub','kpiMatrix',undefined,{year:new Date().getFullYear(),departmentId:String(department.id),groupId:String(group.id)})).items;
 const title='[临时验收] 同源KPI关联-'+Date.now(),project=await call('spm_projects','create',{project_name:title,project_status:'in_progress',priority_level:'medium',sampleTeamId:group.id,owningDepartmentId:department.id,project_progress:0.2}),pid=String(project.id);
 const links=()=>call('rps_kpi_projects','list',undefined,{pageSize:100,filter:JSON.stringify({executionProjectId:pid})});
 try{
  await page.goto(url('rpswr','/kpi/'+matrix[0].id+'/projects/create'));
  await page.getByLabel(/Username or email|用户名或邮箱/).fill(credentials.account);await page.getByLabel(/^Password$|^密码$/).fill(credentials.password);await page.getByRole('button',{name:/^Sign in$|^登录$/}).click();await page.waitForURL(u=>!u.pathname.endsWith('/login'));
  await page.getByLabel('当前部门').selectOption('');await page.goto(url('rpswr','/kpi/'+matrix[0].id+'/projects/create'),{waitUntil:'networkidle'});
  await expect(page.getByLabel('支撑项目名称',{exact:false})).toHaveCount(0);await page.getByLabel('执行项目 *',{exact:true}).selectOption(pid);await expect(page.locator('.rps-note strong')).toHaveText(title);
  await expect(page.getByLabel('所属部门',{exact:false})).toHaveCount(0);await page.getByLabel('实际贡献说明').fill('选项目后直接保存，无须填写名称');await page.getByLabel('达成率 %').fill('33');await page.getByLabel('状态',{exact:true}).selectOption('doing');await page.getByRole('button',{name:'保存',exact:true}).click();
  await expect(page).toHaveURL(new RegExp('/kpi/'+matrix[0].id+'$'));let records=await links();expect(records).toHaveLength(1);expect(records[0].title).toBe(title);expect(records[0].progress).toBe(33);expect(String(records[0].groupId)).toBe(String(group.id));
  await call('rps_kpi_projects','update',{title:'不应采用的第二名称'},{filterByTk:String(records[0].id)});expect((await links())[0].title).toBe(title);
  const renamed=title+'（已改名）';await call('spm_projects','update',{project_name:renamed},{filterByTk:pid});records=await links();expect(records[0].title).toBe(renamed);expect(records[0].progress).toBe(33);expect(records[0].actual_note).toBe('选项目后直接保存，无须填写名称');
  await page.goto(url('rpswr','/kpi/'+matrix[0].id+'/projects/'+records[0].id),{waitUntil:'networkidle'});await expect(page.getByRole('heading',{name:renamed,exact:true})).toBeVisible();await page.goto(url('rpswr','/kpi/'+matrix[0].id+'/projects/'+records[0].id+'/edit'),{waitUntil:'networkidle'});await expect(page.getByLabel('支撑项目名称',{exact:false})).toHaveCount(0);await expect(page.getByText(renamed,{exact:true})).toBeVisible();
  await page.goto(url('sample-project-ai','/projects/'+pid+'?tab=kpis'),{waitUntil:'networkidle'});await page.getByRole('button',{name:'填报贡献',exact:true}).click();const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('贡献标题',{exact:true})).toHaveCount(0);await dialog.getByLabel('独立达成率（%）',{exact:true}).fill('44');await dialog.getByRole('button',{name:'保存',exact:true}).click();await expect(dialog).toHaveCount(0);expect((await links())[0].title).toBe(renamed);
  await page.goto(url('rpswr','/contributions/create?projectId='+pid),{waitUntil:'networkidle'});await expect(page.getByLabel('支撑项目名称',{exact:false})).toHaveCount(0);await page.getByLabel('正式KPI *',{exact:true}).selectOption(String(matrix[1].id));await page.getByLabel('达成率 %').fill('55');await page.getByRole('button',{name:'保存',exact:true}).click();await expect(page).toHaveURL(/\/kpi-projects$/);
  records=await links();expect(records).toHaveLength(2);const renamedAgain=title+'（统一名称）';await call('spm_projects','update',{project_name:renamedAgain},{filterByTk:pid});records=await links();expect(records.map((r:{title:string})=>r.title)).toEqual([renamedAgain,renamedAgain]);expect(records.map((r:{progress:number})=>r.progress).sort()).toEqual([44,55]);expect(Number((await call('spm_projects','get',undefined,{filterByTk:pid})).project_progress)).toBe(0.2);
  await page.reload({waitUntil:'networkidle'});await expect(page.getByTestId('execution-project-card').filter({has:page.getByRole('heading',{name:renamedAgain,exact:true})})).toHaveCount(1);
 }finally{
  for(const c of await links())await call('rps_kpi_projects','destroy',{}, {filterByTk:String(c.id)});await call('spm_projects','destroy',{}, {filterByTk:pid});const logs=await call('spm_change_logs','list',undefined,{pageSize:100,filter:JSON.stringify({$or:[{project_id:pid},{record_id:pid,resource:'spm_projects'}]})});for(const l of logs)await call('spm_change_logs','destroy',{}, {filterByTk:String(l.id)});
 }
});
