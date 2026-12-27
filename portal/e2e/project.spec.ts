import { test, expect, type Page, type APIRequestContext } from '@playwright/test';
import { loadPortalE2EEnvironment, resolvePortalTestURL } from './support';
const env = loadPortalE2EEnvironment();
const account = process.env.NOCOBASE_E2E_ACCOUNT!;
const password = process.env.NOCOBASE_E2E_PASSWORD!;
const groupTitle = '打印工艺组';
async function login(page: Page, request: APIRequestContext, kind = 'editor') {
  const name =
    kind === 'editor' ? account : process.env['NOCOBASE_E2E_' + kind.toUpperCase() + '_ACCOUNT'];
  const pass =
    kind === 'editor' ? password : process.env['NOCOBASE_E2E_' + kind.toUpperCase() + '_PASSWORD'];
  const res = await request.post(env.apiURL + '/auth:signIn', {
    data: { account: name, password: pass },
  });
  expect(res.ok()).toBeTruthy();
  const { data } = await res.json();
  await page.addInitScript(
    ({ token, role }) => {
      localStorage.setItem('NOCOBASE_TOKEN', token);
      localStorage.setItem('NOCOBASE_ROLE', role);
      localStorage.setItem('NOCOBASE_LOCALE', 'zh-CN');
    },
    { token: data.token, role: kind === 'denied' ? 'member' : 'r_sample_project_' + kind },
  );
  return data.token as string;
}
test('创建项目、先派组、组内执行、讨论、里程碑与甲方验收', async ({ page, request }) => {
  test.setTimeout(65_000);
  page.on('pageerror', (e) => console.log('BROWSER', e.message));
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) console.log('PAGE', f.url());
  });
  const token = await login(page, request),
    headers = {
      Authorization: 'Bearer ' + token,
      'X-Role': 'r_sample_project_editor',
      'X-Portal': 'sample-project-ai',
    };
  const name = 'E2E 夹具试制 ' + Date.now();
  const origin = resolvePortalTestURL(
    env,
    '/projects?view=list&q=' + encodeURIComponent(name) + '#origin',
  );
  await page.goto(origin);
  await page.getByRole('button', { name: '新建项目', exact: true }).click();
  await page.getByLabel(/项目名称/).fill(name);
  await page.getByLabel('项目价值', { exact: true }).fill('验证首件试装与定位重复性');
  await page.getByLabel('甲方验收标准', { exact: true }).fill('甲方现场试装通过并确认关键尺寸');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page).toHaveURL(origin);
  await page.getByRole('link', { name, exact: true }).click();
  const projectId = page.url().match(/projects\/([^/?#]+)/)![1];
  await page.getByRole('button', { name: '项目任务', exact: true }).click();
  await page.getByRole('button', { name: '新建任务', exact: true }).click();
  await page.getByLabel(/任务名称/).fill('首件打印与尺寸复测');
  await page.getByLabel(/主责小组/).selectOption({ label: groupTitle });
  await page.getByLabel('截止日期', { exact: true }).fill('2026-12-20');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('button', { name: '首件打印与尺寸复测', exact: true }).click();
  await expect(page.getByText('待安排', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  const owner = page.getByLabel('执行人', { exact: true });
  await expect.poll(() => owner.locator('option').count()).toBeGreaterThan(1);
  const ownerId = await owner.locator('option').nth(1).getAttribute('value');
  await owner.selectOption(ownerId!);
  await page.getByLabel('执行卡点', { exact: true }).fill('等待工艺复核打印方向');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('等待工艺复核打印方向', { exact: true }).last()).toBeVisible();
  await page.getByLabel('讨论内容', { exact: true }).fill('已核对图纸版本，安排首件复测。');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByText('已核对图纸版本，安排首件复测。', { exact: true })).toBeVisible();
  await page.getByLabel('更新任务状态', { exact: true }).selectOption('completed');
  await expect(page.getByLabel('更新任务状态')).toHaveValue('completed');
  await page.getByRole('button', { name: '关闭任务', exact: true }).click();
  await page.getByRole('button', { name: '项目计划', exact: true }).click();
  await page.getByRole('button', { name: '里程碑', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: '项目计划', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '新增里程碑', exact: true }).click();
  await page.getByLabel(/里程碑名称/).fill('甲方首件试装');
  await page.getByLabel('计划完成日', { exact: true }).fill('2026-12-22');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('heading', { name: '甲方首件试装', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '登记甲方验收', exact: true }).click();
  await expect(
    page
      .getByRole('dialog')
      .filter({ has: page.getByRole('heading', { name: '登记甲方验收', exact: true }) }),
  ).toBeVisible();
  await page.getByLabel(/甲方实际验收日期/).fill(new Date().toISOString().slice(0, 10));
  await page.getByRole('button', { name: '确认甲方验收', exact: true }).click();
  await page.getByRole('button', { name: '项目概况', exact: true }).click();
  await expect(page.getByText('甲方已确认验收', { exact: true })).toBeVisible();
  await expect(page.getByText('100%', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('甲方已确认验收', { exact: true })).toBeVisible();
  const r = await request.get(env.apiURL + '/spm_projects:get', {
    params: { filterByTk: projectId },
    headers,
  });
  expect((await r.json()).data.project_status).toBe('completed');
});
test('只读角色不能创建或写入，未授权角色不能进入门户', async ({ page, request }) => {
  const token = await login(page, request, 'reader');
  await page.goto(resolvePortalTestURL(env, '/projects'));
  await expect(page.getByRole('heading', { name: '项目', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '新建项目', exact: true })).toHaveCount(0);
  const response = await request.post(env.apiURL + '/spm_projects:create', {
    headers: {
      Authorization: 'Bearer ' + token,
      'X-Role': 'r_sample_project_reader',
      'X-Portal': 'sample-project-ai',
    },
    data: { project_name: '不应保存' },
  });
  expect(response.status()).toBe(403);
  await page.goto(resolvePortalTestURL(env, '/projects/create'));
  await expect(page.getByText(/无权|没有.*权限/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: '保存', exact: true })).toHaveCount(0);
});
test('窄屏可展开导航，任务视图与路由筛选可刷新', async ({ page, request }) => {
  await login(page, request);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(resolvePortalTestURL(env, '/tasks?view=board&priority=high'));
  await expect(page.getByRole('button', { name: '看板', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '展开导航' }).click();
  await page.locator('aside nav').getByRole('link', { name: '任务中心', exact: true }).click();
  await page.getByRole('navigation', { name: '任务范围' }).getByText('我的任务').click();
  await expect(page.getByRole('heading', { name: '我的任务', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: '我的任务', exact: true })).toBeVisible();
});
test('服务端拒绝跨项目关联、任务循环和未来验收日期', async ({ page, request }) => {
  const token = await login(page, request),
    headers = {
      Authorization: 'Bearer ' + token,
      'X-Role': 'r_sample_project_editor',
      'X-Portal': 'sample-project-ai',
    };
  const post = async (
    resource: string,
    action: string,
    data: unknown,
    params: Record<string, string | number> = {},
  ) => request.post(env.apiURL + '/' + resource + ':' + action, { headers, data, params });
  const create = async (resource: string, data: unknown) => {
    const r = await post(resource, 'create', data);
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).data;
  };
  const p = await create('spm_projects', { project_name: 'E2E 任务树边界 ' + Date.now() }),
    other = await create('spm_projects', { project_name: 'E2E 关联边界 ' + Date.now() });
  const groups = await request.get(env.apiURL + '/departments:list', {
    headers,
    params: { pageSize: 20 },
  });
  const team = (await groups.json()).data[0];
  const task = await create('spm_project_tasks', {
      task_name: '父任务',
      project_id: p.id,
      sampleTeamId: team.id,
    }),
    child = await create('spm_project_tasks', {
      task_name: '子任务',
      project_id: p.id,
      sampleTeamId: team.id,
      parentId: task.id,
    });
  const milestone = await create('spm_project_milestones', {
    milestone_name: '另一项目的里程碑',
    project_id: other.id,
    status: 'planned',
  });
  expect(
    (
      await post(
        'spm_project_tasks',
        'update',
        { milestone_id: milestone.id },
        { filterByTk: task.id },
      )
    ).ok(),
  ).toBeFalsy();
  expect(
    (
      await post('spm_project_tasks', 'update', { parentId: child.id }, { filterByTk: task.id })
    ).ok(),
  ).toBeFalsy();
  expect(
    (
      await post(
        'spm_project_tasks',
        'update',
        { start_date: '2026-12-20', due_date: '2026-12-19' },
        { filterByTk: task.id },
      )
    ).ok(),
  ).toBeFalsy();
  expect(
    (
      await post('spm_projects', 'update', { actual_end_date: '2099-01-01' }, { filterByTk: p.id })
    ).ok(),
  ).toBeFalsy();
  expect(
    (await post('spm_task_comments', 'create', { task_id: task.id, content: '   ' })).ok(),
  ).toBeFalsy();
  const r = await request.get(env.apiURL + '/spm_project_tasks:get', {
    headers,
    params: { filterByTk: task.id },
  });
  expect((await r.json()).data.parentId).toBeNull();
});
test('无门户授权的用户直接访问时被拒绝', async ({ page, request }) => {
  await login(page, request, 'denied');
  await page.goto(resolvePortalTestURL(env, '/projects'));
  await expect(page.getByText(/无权访问此门户|没有访问权限/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: '新建项目', exact: true })).toHaveCount(0);
});

async function taskFixture(page: Page, request: APIRequestContext) {
  const token = await login(page, request);
  const headers = {
    Authorization: 'Bearer ' + token,
    'X-Role': 'r_sample_project_editor',
    'X-Portal': 'sample-project-ai',
  };
  const create = async (resource: string, data: unknown) => {
    const r = await request.post(env.apiURL + '/' + resource + ':create', { headers, data });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).data;
  };
  const self = (await (await request.get(env.apiURL + '/auth:check', { headers })).json()).data;
  const teams = (
    await (
      await request.get(env.apiURL + '/departments:list', { headers, params: { pageSize: 100 } })
    ).json()
  ).data;
  let team = teams[0];
  for (const candidate of teams) {
    const members = (
      await (
        await request.get(env.apiURL + '/departments/' + candidate.id + '/members:list', {
          headers,
          params: { filter: JSON.stringify({ id: self.id }) },
        })
      ).json()
    ).data;
    if (members?.length) {
      team = candidate;
      break;
    }
  }
  const title = 'E2E 详情排期 ' + Date.now();
  const project = await create('spm_projects', { project_name: title });
  const task = await create('spm_project_tasks', {
    priority_level: 'medium',
    task_status: 'todo',
    project_id: project.id,
    task_name: title + ' 父任务',
    sampleTeamId: team.id,
    owner_id: self.id,
    start_date: '2026-12-08',
    due_date: '2026-12-14',
  });
  const child = await create('spm_project_tasks', {
    project_id: project.id,
    task_name: title + ' 子任务',
    sampleTeamId: team.id,
    parentId: task.id,
    start_date: '2026-12-09',
    due_date: '2026-12-11',
  });
  const blank = await create('spm_project_tasks', {
    project_id: project.id,
    task_name: title + ' 未排期',
    sampleTeamId: team.id,
  });
  const read = async (id: string | number) =>
    (
      await (
        await request.get(env.apiURL + '/spm_project_tasks:get', {
          headers,
          params: { filterByTk: id },
        })
      ).json()
    ).data;
  return { headers, project, task, child, blank, team, read };
}

test('项目排期、小组派工、我的任务均可打开、编辑、刷新并返回原筛选', async ({ page, request }) => {
  test.setTimeout(100_000);
  const f = await taskFixture(page, request);
  for (const host of ['schedule', 'teams', 'mine']) {
    const path =
      '/' +
      host +
      '?view=list&q=' +
      encodeURIComponent(f.task.task_name) +
      '&team=' +
      f.team.id +
      '#return-here';
    const origin = resolvePortalTestURL(env, path);
    await page.goto(origin);
    await page.getByRole('button', { name: f.task.task_name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: f.task.task_name, exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp('/' + host + '/show/' + f.task.id));
    expect(new URL(page.url()).searchParams.get('team')).toBe(String(f.team.id));
    expect(new URL(page.url()).searchParams.get('q')).toBe(f.task.task_name);
    if (host === 'teams') await expect(page.locator('.team-heading h2')).toHaveText(f.team.title);
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    const marker = '已从' + host + '核对详情';
    expect(new URL(page.url()).searchParams.get('team')).toBe(String(f.team.id));
    if (host === 'teams') await expect(page.locator('.team-heading h2')).toHaveText(f.team.title);
    await page.getByLabel('执行卡点', { exact: true }).fill(marker);
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByText(marker, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '关闭任务', exact: true }).click();
    await expect(page).toHaveURL(origin);
    await page.getByRole('button', { name: f.task.task_name, exact: true }).click();
    await page.reload();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText(marker, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '关闭任务', exact: true }).click();
    await expect(page).toHaveURL(origin);
    await page.getByRole('button', { name: f.task.task_name, exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(origin);
    await page.goForward();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button', { name: '关闭任务', exact: true }).click();
    await expect(page).toHaveURL(origin);
    expect((await f.read(f.task.id)).sample_blocker).toBe(marker);
    await page.goto(
      resolvePortalTestURL(
        env,
        '/' +
          host +
          '/show/' +
          f.task.id +
          '?view=list&q=' +
          encodeURIComponent(f.task.task_name) +
          '&team=' +
          f.team.id +
          '#return-here',
      ),
    );
    await expect(page.getByRole('heading', { name: f.task.task_name, exact: true })).toBeVisible();
    if (host === 'teams') {
      await page.getByRole('button', { name: '拆分子任务', exact: true }).click();
      await expect(page).toHaveURL(new RegExp('/teams/create'));
      expect(new URL(page.url()).searchParams.get('team')).toBe(String(f.team.id));
      await expect(page.locator('.team-heading h2')).toHaveText(f.team.title);
      await page.getByRole('button', { name: '关闭编辑', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: f.task.task_name, exact: true }),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: '关闭任务', exact: true }).click();
    await expect(page).toHaveURL(origin);
  }
});

test('项目甘特图与全局排期支持详情、拖动、两端缩放、空白排期及撤销', async ({ page, request }) => {
  test.setTimeout(120_000);
  const f = await taskFixture(page, request);
  await page.goto(resolvePortalTestURL(env, '/projects/' + f.project.id + '?tab=gantt'));
  await expect(page.getByTestId('gantt-bar-' + f.child.id)).toBeVisible();
  await page.getByTestId('gantt-bar-' + f.task.id).click();
  await expect(page.getByRole('heading', { name: f.task.task_name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByLabel('任务说明与交付结果', { exact: true }).fill('甘特图内编辑详情');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('甘特图内编辑详情', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭任务', exact: true }).click();
  await expect(page).toHaveURL(new RegExp('tab=gantt'));
  await page.goto(
    resolvePortalTestURL(env, '/schedule?q=' + encodeURIComponent(f.project.project_name)),
  );
  const todayInset = () =>
    page.locator('.gantt-today').evaluate((node) => {
      const frame = node.closest('.gantt-frame')!;
      const label = frame.querySelector('.gantt-corner')!;
      return (
        node.getBoundingClientRect().left -
        frame.getBoundingClientRect().left -
        label.getBoundingClientRect().width
      );
    });
  for (const scale of ['适应', '日', '周', '月', '适应']) {
    await page.getByRole('button', { name: scale, exact: true }).click();
    await expect.poll(todayInset).toBeGreaterThanOrEqual(23);
    await expect.poll(todayInset).toBeLessThanOrEqual(83);
  }
  await page.locator('.gantt-frame').evaluate((node) => {
    node.scrollLeft = 0;
  });
  await page.getByRole('button', { name: '今天', exact: true }).click();
  await expect.poll(todayInset).toBeGreaterThanOrEqual(23);
  await expect.poll(todayInset).toBeLessThanOrEqual(83);
  await page.getByRole('button', { name: '日', exact: true }).click();
  const drag = async (target: ReturnType<Page['getByTestId']>, delta: number) => {
    const box = await target.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width / 2 + delta, box!.y + box!.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole('status').filter({ hasText: '正在保存排期' })).toHaveCount(0);
  };
  const bar = page.getByTestId('gantt-bar-' + f.task.id);
  await drag(bar, 38 * 2);
  await expect
    .poll(async () => (await f.read(f.task.id)).start_date?.slice(0, 10))
    .toBe('2026-12-10');
  expect((await f.read(f.task.id)).due_date?.slice(0, 10)).toBe('2026-12-16');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await drag(page.getByTestId('gantt-start-' + f.task.id), 38);
  await expect
    .poll(async () => (await f.read(f.task.id)).start_date?.slice(0, 10))
    .toBe('2026-12-11');
  await drag(page.getByTestId('gantt-end-' + f.task.id), 38);
  await expect
    .poll(async () => (await f.read(f.task.id)).due_date?.slice(0, 10))
    .toBe('2026-12-17');
  await page.getByRole('button', { name: '撤销排期', exact: true }).click();
  await expect
    .poll(async () => (await f.read(f.task.id)).due_date?.slice(0, 10))
    .toBe('2026-12-16');
  // A different editor changes the record after our last save; undo must not overwrite it.
  await drag(page.getByTestId('gantt-end-' + f.task.id), 38);
  await expect
    .poll(async () => (await f.read(f.task.id)).due_date?.slice(0, 10))
    .toBe('2026-12-17');
  await request.post(env.apiURL + '/spm_project_tasks:update', {
    headers: f.headers,
    params: { filterByTk: f.task.id },
    data: { due_date: '2026-12-20' },
  });
  await page.getByRole('button', { name: '撤销排期', exact: true }).click();
  await expect(page.getByText('该任务排期已发生变化，请刷新核对后再调整。')).toBeVisible();
  expect((await f.read(f.task.id)).due_date?.slice(0, 10)).toBe('2026-12-20');
  const blank = page.getByTestId('gantt-track-' + f.blank.id),
    box = await blank.boundingBox();
  await page.mouse.move(box!.x + 38 * 4, box!.y + 20);
  await page.mouse.down();
  await page.mouse.move(box!.x + 38 * 7, box!.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => Boolean((await f.read(f.blank.id)).start_date)).toBe(true);
  const saved = await f.read(f.blank.id);
  expect(saved.due_date > saved.start_date).toBeTruthy();
  await page.reload();
  await expect(page.getByTestId('gantt-bar-' + f.blank.id)).toBeVisible();
  await page.getByTestId('gantt-bar-' + f.child.id).click();
  await expect(page.getByRole('heading', { name: f.child.task_name, exact: true })).toBeVisible();
  await page.getByRole('button', { name: '关闭任务', exact: true }).click();
  await page.getByRole('button', { name: '折叠' + f.task.task_name, exact: true }).click();
  await expect(page.getByTestId('gantt-bar-' + f.child.id)).toHaveCount(0);
  const readerToken = await login(page, request, 'reader');
  await page.goto(resolvePortalTestURL(env, '/projects/' + f.project.id + '?tab=gantt'));
  await expect(page.getByTestId('gantt-bar-' + f.task.id)).toBeVisible();
  await expect(page.getByTestId('gantt-start-' + f.task.id)).toHaveCount(0);
  await page.getByTestId('gantt-bar-' + f.task.id).click();
  await expect(page.getByRole('heading', { name: f.task.task_name, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑', exact: true })).toHaveCount(0);
  const forbidden = await request.post(env.apiURL + '/spm_project_tasks:update', {
    headers: {
      ...f.headers,
      Authorization: 'Bearer ' + readerToken,
      'X-Role': 'r_sample_project_reader',
    },
    params: { filterByTk: f.task.id },
    data: { due_date: '2026-12-22' },
  });
  expect(forbidden.status()).toBe(403);
});

test('集团目录与原生用户可用于负责人、成员和执行人，查询不建号且拒绝组外指派', async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const token = await login(page, request),
    headers = {
      Authorization: 'Bearer ' + token,
      'X-Role': 'r_sample_project_editor',
      'X-Portal': 'sample-project-ai',
    };
  const get = async (resource: string, params: Record<string, string | number> = {}) => {
    const r = await request.get(env.apiURL + '/' + resource, { headers, params });
    expect(r.ok(), await r.text()).toBeTruthy();
    return (await r.json()).data;
  };
  const self = await get('auth:check');
  const countBefore = (
    await (
      await request.get(env.apiURL + '/users:list', { headers, params: { pageSize: 1 } })
    ).json()
  ).meta.count;
  const matched = (
    await (
      await request.post(env.apiURL + '/employeeDirectory:matchUsers', {
        headers,
        data: { selections: [{ loginName: '80000060' }] },
      })
    ).json()
  ).data;
  const missing = !matched.users?.length;
  const title = 'E2E 双来源选人 ' + Date.now();
  await page.goto(resolvePortalTestURL(env, '/projects?view=list&q=' + encodeURIComponent(title)));
  await page.getByRole('button', { name: '新建项目', exact: true }).click();
  await page.getByLabel(/项目名称/).fill(title);
  await page.getByRole('button', { name: '集团员工', exact: true }).click();
  await page.getByLabel('集团员工姓名或工号').fill('80000060');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByText('模拟员工60', { exact: false })).toBeVisible();
  const countAfter = (
    await (
      await request.get(env.apiURL + '/users:list', { headers, params: { pageSize: 1 } })
    ).json()
  ).meta.count;
  expect(typeof countBefore).toBe('number');
  expect(countAfter).toBe(countBefore);
  await page.getByRole('button', { name: '选择', exact: true }).click();
  if (missing) {
    await expect(page.getByRole('button', { name: '准备账号并选择', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '准备账号并选择', exact: true }).click();
  }
  const owner = page.getByLabel('项目负责人', { exact: true });
  await expect(owner).not.toHaveValue('');
  const nativeId = await owner.inputValue();
  expect(nativeId).not.toBe('80000060');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  const projects = await get('spm_projects:list', {
    filter: JSON.stringify({ project_name: title }),
  });
  const project = projects[0];
  expect(String(project.project_owner_id)).toBe(nativeId);
  await page.goto(resolvePortalTestURL(env, '/projects/' + project.id + '/member/create'));
  await page.getByRole('button', { name: '集团员工', exact: true }).click();
  await page.getByLabel('集团员工姓名或工号').fill('模拟员工');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await expect(page.getByText(/第 1 页/)).toBeVisible();
  await page.getByRole('button', { name: '下一页', exact: true }).click();
  await expect(page.getByText(/第 2 页/)).toBeVisible();
  await page.getByLabel('集团员工姓名或工号').fill('80000060');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await page.getByRole('button', { name: '选择', exact: true }).click();
  await expect(page.getByLabel('项目成员', { exact: true })).toHaveValue(nativeId);
  await page.getByLabel(/项目职责/).fill('集团目录人员映射验证');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const members = await get('spm_project_members:list', {
    filter: JSON.stringify({ project_id: project.id }),
  });
  expect(
    members.some((m: { employee_id: string }) => String(m.employee_id) === nativeId),
  ).toBeTruthy();
  await page.goto(resolvePortalTestURL(env, '/projects/' + project.id + '/task/create'));
  await page.getByLabel(/任务名称/).fill('双来源执行人范围校验');
  await page.getByLabel(/主责小组/).selectOption({ label: groupTitle });
  await page.getByRole('button', { name: '集团员工', exact: true }).click();
  await page.getByLabel('集团员工姓名或工号').fill('80000060');
  await page.getByRole('button', { name: '查询', exact: true }).click();
  await page.getByRole('button', { name: '选择', exact: true }).click();
  await expect(
    page.getByText('该员工尚未加入所选小组，请先在原系统部门管理中配置小组成员。', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '系统用户', exact: true }).click();
  const executor = page.getByLabel('执行人', { exact: true });
  await expect.poll(() => executor.locator('option').count()).toBeGreaterThan(1);
  await executor.selectOption(String(self.id));
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const tasks = await get('spm_project_tasks:list', {
    filter: JSON.stringify({ project_id: project.id }),
  });
  expect(String(tasks[0].owner_id)).toBe(String(self.id));
  const rt = await login(page, request, 'reader');
  const denied = await request.post(env.apiURL + '/employeeDirectory:ensureUsers', {
    headers: { Authorization: 'Bearer ' + rt, 'X-Role': 'r_sample_project_reader' },
    data: { selections: [{ loginName: '80000059' }] },
  });
  expect(denied.status()).toBe(403);
});
