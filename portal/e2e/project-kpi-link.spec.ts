import {test,expect} from '@playwright/test';
import {loadPortalE2EEnvironment,requirePortalE2ECredentials} from './support';
test.use({actionTimeout:15_000,navigationTimeout:30_000});
const env=loadPortalE2EEnvironment(),credentials=requirePortalE2ECredentials(env),base=env.apiURL.replace(/\/api\/?$/,''),url=(app:string,path:string)=>base+'/x/'+app+path;
test('任意执行项目在两应用同源展示，可在项目管理关联与填报多个KPI',async({page,request,browser})=>{
 test.setTimeout(180_000);
 const login=await request.post(env.apiURL+'/auth:signIn',{data:{account:credentials.account,password:credentials.password}});expect(login.ok()).toBeTruthy();
 const headers={Authorization:'Bearer '+(await login.json()).data.token,'X-Role':'root','X-Portal':'sample-project-ai'};
 const call=async(r:string,a:string,data?:object,params:Record<string,string|number>={})=>{const response=await request[data?'post':'get'](env.apiURL+'/'+r+':'+a,{headers,data,params});return response;};
 const org=(await(await call('departmentWorkspace','context')).json()).data,
  department=org.departments.find((d:{title:string})=>d.title==='3DC'),group=org.groups.find((g:{title:string})=>g.title==='前沿');
 const matrix=(await(await call('rpsHub','kpiMatrix',undefined,{year:new Date().getFullYear(),departmentId:String(department.id),groupId:String(group.id)})).json()).data.items;
 expect(matrix.length).toBeGreaterThanOrEqual(2);
 const title='[临时验收] 同源KPI关联-'+Date.now();let projectId='';
 try{
  const create=await call('spm_projects','create',{project_name:title,project_type:'kpi',project_status:'in_progress',priority_level:'medium',sampleTeamId:group.id,owningDepartmentId:department.id,project_progress:0.2});expect(create.ok()).toBeTruthy();projectId=String((await create.json()).data.id);
  await page.goto(url('sample-project-ai','/projects/'+projectId+'?tab=kpis'));
  await page.getByLabel(/Username or email|用户名或邮箱/).fill(credentials.account);await page.getByLabel(/^Password$|^密码$/).fill(credentials.password);await page.getByRole('button',{name:/^Sign in$|^登录$/}).click();await page.waitForURL(u=>!u.pathname.endsWith('/login'));
  await page.getByLabel('当前部门').selectOption('');
  await page.goto(url('rpswr','/kpi-projects'),{waitUntil:'networkidle'});
  const card=page.getByTestId('execution-project-card').filter({has:page.getByRole('heading',{name:title,exact:true})});await expect(card).toBeVisible();await expect(card).toContainText('待设置 KPI');
  await expect(page.getByTestId('execution-project-card')).toHaveCount(7);
  await page.goto(url('sample-project-ai','/projects/'+projectId+'?tab=kpis'),{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'关联正式KPI',exact:true}).click();await expect(page).toHaveURL(new RegExp('/system/contribution/create'));
  const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await dialog.getByLabel('正式KPI',{exact:true}).selectOption(String(matrix[0].id));
  await dialog.getByLabel('本项目贡献目标',{exact:true}).fill('独立目标37，不按任务计算');await dialog.getByLabel('实际达成说明',{exact:true}).fill('真实接口验收');await dialog.getByLabel('独立达成率（%）',{exact:true}).fill('37');await dialog.getByLabel('贡献权重（%）',{exact:true}).fill('25');
  await dialog.getByRole('button',{name:'保存',exact:true}).click();await expect(dialog).toHaveCount(0);
  const contribution=page.getByTestId('project-contribution').filter({has:page.getByRole('heading',{name:matrix[0].title,exact:true})});await expect(contribution).toContainText('37%');
  await contribution.getByRole('button',{name:'填报贡献',exact:true}).click();await expect(dialog.getByLabel('独立达成率（%）',{exact:true})).toHaveValue('37');
  await page.reload({waitUntil:'networkidle'});await expect(dialog.getByLabel('独立达成率（%）',{exact:true})).toHaveValue('37');await dialog.getByLabel('独立达成率（%）',{exact:true}).fill('52');await dialog.getByRole('button',{name:'保存',exact:true}).click();await expect(dialog).toHaveCount(0);await expect(contribution).toContainText('52%');
  await page.getByRole('button',{name:'关联正式KPI',exact:true}).click();await expect(dialog.getByLabel('正式KPI').locator('option')).toHaveCount(matrix.length); // placeholder + remaining
  await dialog.getByLabel('正式KPI',{exact:true}).selectOption(String(matrix[1].id));await dialog.getByLabel('独立达成率（%）',{exact:true}).fill('64');await dialog.getByRole('button',{name:'保存',exact:true}).click();await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('project-contribution')).toHaveCount(2);
  await page.goto(url('rpswr','/kpi-projects'),{waitUntil:'networkidle'});await expect(page.getByTestId('execution-project-card')).toHaveCount(7);await expect(card.getByTestId('rps-project-contribution')).toHaveCount(2);await expect(card).toContainText('52%');await expect(card).toContainText('64%');
  await page.reload({waitUntil:'networkidle'});await expect(card).toContainText('52%');await card.getByRole('link',{name:matrix[0].title,exact:true}).click();await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();await expect(page.getByText('真实接口验收',{exact:true})).toBeVisible();
  // Project ownership, not the viewer's previous department selection, drives KPI choices.
  const tooling=org.departments.find((d:{title:string})=>d.title==='Tooling');await page.getByLabel('当前部门').selectOption(String(tooling.id));
  await page.goto(url('sample-project-ai','/projects/'+projectId+'/system/contribution/create?tab=kpis'),{waitUntil:'networkidle'});await expect(page.getByText('当前范围没有可新增关联的指标',{exact:false})).toBeVisible();await page.getByRole('dialog').getByRole('button',{name:'关闭编辑',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);
  const links=(await(await call('rps_kpi_projects','list',undefined,{pageSize:100,filter:JSON.stringify({executionProjectId:projectId})})).json()).data;expect(links).toHaveLength(2);expect(links.find((l:{kpiId:string|number})=>String(l.kpiId)===String(matrix[0].id)).progress).toBe(52);
  const duplicate=await call('rps_kpi_projects','create',{title,kpiId:matrix[0].id,executionProjectId:projectId,groupId:group.id,owningDepartmentId:department.id,status:'doing',progress:1});expect(duplicate.status()).toBe(409);
  const other=(await(await call('rpsHub','kpiMatrix',undefined,{year:new Date().getFullYear(),departmentId:String(tooling.id)})).json()).data.items[0];
  const foreign=await call('rps_kpi_projects','create',{title,kpiId:other.id,executionProjectId:projectId,groupId:group.id,owningDepartmentId:department.id,status:'doing'});expect(foreign.status()).toBe(400);
  const unchanged=(await(await call('spm_projects','get',undefined,{filterByTk:projectId})).json()).data;expect(Number(unchanged.project_progress)).toBe(0.2);
  await page.getByLabel('当前部门').selectOption('');await page.goto(url('rpswr','/kpi-projects'),{waitUntil:'networkidle'});await page.setViewportSize({width:390,height:844});await expect(card).toBeVisible();expect(await page.locator('body').evaluate(e=>e.scrollWidth<=innerWidth+2)).toBeTruthy();await page.screenshot({path:'../../project-kpi-unification/项目卡片-手机.png',fullPage:true});
  const anonymous=await browser.newContext();try{const p=await anonymous.newPage();await p.goto(url('sample-project-ai','/projects/'+projectId+'/system/contribution/create'));await expect(p.getByLabel(/Username or email|用户名或邮箱/)).toBeVisible();}finally{await anonymous.close();}
 }finally{
  if(projectId){const r=await call('rps_kpi_projects','list',undefined,{pageSize:100,filter:JSON.stringify({executionProjectId:projectId})});for(const c of (await r.json()).data){const d=await call('rps_kpi_projects','destroy',{}, {filterByTk:String(c.id)});expect(d.ok()).toBeTruthy();}const d=await call('spm_projects','destroy',{}, {filterByTk:projectId});expect(d.ok()).toBeTruthy();
   const logs=await call('spm_change_logs','list',undefined,{pageSize:100,filter:JSON.stringify({$or:[{project_id:projectId},{record_id:projectId,resource:'spm_projects'}]})});for(const l of (await logs.json()).data)await call('spm_change_logs','destroy',{}, {filterByTk:String(l.id)});
  }
 }
});
