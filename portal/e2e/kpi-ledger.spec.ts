import { test, expect, type Page } from '@playwright/test';
import { loadPortalE2EEnvironment, requirePortalE2ECredentials } from './support';

const env = loadPortalE2EEnvironment();
const credentials = requirePortalE2ECredentials(env);
const appBase = env.apiURL.replace(/\/api\/?$/, '');
const ledger = appBase + '/x/sample-project-ai/kpis';

test('项目KPI台账显示RPS同源指标，保留共享指标与项目数并移除旧指标入口', async ({page, request, browser}) => {
  test.setTimeout(120_000);
  const errors: string[] = [], oldListRequests: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (new URL(r.url()).pathname.endsWith('/spm_kpis:list')) oldListRequests.push(r.url()); });
  const login = await request.post(env.apiURL + '/auth:signIn', {data: {account: credentials.account, password: credentials.password}});
  expect(login.ok()).toBeTruthy();
  const headers = {Authorization: 'Bearer ' + (await login.json()).data.token, 'X-Role': 'root', 'X-Portal': 'sample-project-ai'};
  const contextResponse = await request.get(env.apiURL + '/departmentWorkspace:context', {headers});
  expect(contextResponse.ok()).toBeTruthy();
  const context = (await contextResponse.json()).data;
  async function source(departmentId = '', groupId = '') {
    const r = await request.get(env.apiURL + '/rpsHub:kpiMatrix', {headers, params: {year: new Date().getFullYear(), departmentId, groupId}});
    expect(r.ok()).toBeTruthy();
    return (await r.json()).data.items as {id: string|number; title: string; current_value: number|null; unit: string}[];
  }
  async function openList(p: Page) {
    await p.goto(ledger, {waitUntil:'networkidle'});
    await expect(p.getByRole('heading', {name:'KPI 台账', exact:true})).toBeVisible();
  }
  const all = await source();
  expect(all.length).toBeGreaterThan(0);
  await page.goto(ledger);
  await page.getByLabel(/Username or email|用户名或邮箱/).fill(credentials.account);
  await page.getByLabel(/^Password$|^密码$/).fill(credentials.password);
  await page.getByRole('button', {name:/^Sign in$|^登录$/}).click();
  await page.waitForURL(u => !u.pathname.endsWith('/login'));
  await page.getByLabel('当前部门').selectOption('');
  await openList(page);
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(all.length);
  for (const k of all) {
    const card = page.getByTestId('canonical-kpi-card').filter({has:page.getByRole('heading', {name:k.title,exact:true})});
    const value = card.locator('dl > div').filter({has:page.getByText('当期达成',{exact:true})}).locator('dd');
    const formatted = k.current_value == null ? '—' : `${Number(k.current_value).toLocaleString('zh-CN',{maximumFractionDigits:2})}${k.unit==='%'?'%':k.unit?' '+k.unit:''}`;
    await expect(value).toHaveText(formatted);
  }
  expect(oldListRequests).toHaveLength(0);
  await page.reload({waitUntil:'networkidle'});
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(all.length);
  const first = all[0];
  await page.getByTestId('canonical-kpi-card').filter({has:page.getByRole('heading',{name:first.title,exact:true})}).getByRole('link',{name:'查看详情与日期节点 →'}).click();
  await expect(page).toHaveURL(new RegExp('/x/rpswr/kpi/'+first.id+'$'));
  await expect(page.getByRole('heading',{name:first.title,exact:true})).toBeVisible();
  await page.goBack({waitUntil:'networkidle'});
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(all.length);

  const department = context.departments.find((d: {title:string}) => d.title === '3DC') || context.departments[0];
  expect(department).toBeTruthy();
  await page.getByLabel('当前部门').selectOption(String(department.id));
  await openList(page);
  const inDepartment = await source(String(department.id));
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(inDepartment.length);
  const group = context.groups.find((g:{departmentId:string|number}) => String(g.departmentId) === String(department.id));
  expect(group).toBeTruthy();
  await page.getByLabel('当前小组').selectOption(String(group.id));
  await openList(page);
  const inGroup = await source(String(department.id), String(group.id));
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(inGroup.length);
  for (const k of inGroup) await expect(page.getByRole('heading',{name:k.title,exact:true})).toBeVisible();
  const countsResponse = await request.post(env.apiURL+'/rps_kpi_projects:query', {headers, data:{measures:[{field:['id'],aggregation:'count',alias:'count'}],dimensions:[{field:['kpiId'],alias:'kpiId'}],filter:{groupId:group.id}}});
  expect(countsResponse.ok()).toBeTruthy();
  const counts = (await countsResponse.json()).data as {kpiId:string|number;count:number}[];
  for (const k of inGroup) {
    const count = counts.find(c=>String(c.kpiId)===String(k.id))?.count || 0;
    await expect(page.getByTestId('canonical-kpi-card').filter({has:page.getByRole('heading',{name:k.title,exact:true})})).toContainText(new RegExp('支撑项目\\s*'+count+'\\s*个'));
  }
  await page.getByLabel('当前部门').selectOption('');
  await openList(page);
  await expect(page.getByText('旧指标历史（只读）',{exact:true})).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByTestId('canonical-kpi-card')).toHaveCount(all.length);
  expect(await page.locator('body').evaluate(el=>el.scrollWidth<=innerWidth+2)).toBeTruthy();
  expect(errors).toEqual([]);

  const anonymous = await browser.newContext();
  try {
    const denied = await anonymous.request.get(env.apiURL+'/rpsHub:kpiMatrix');
    expect([401,403]).toContain(denied.status());
    const p = await anonymous.newPage();
    await p.goto(ledger);
    await expect(p.getByLabel(/Username or email|用户名或邮箱/)).toBeVisible();
    await expect(p.getByTestId('canonical-kpi-card')).toHaveCount(0);
  } finally { await anonymous.close(); }
});
