import { expect, test } from '@playwright/test';

test('任务卡点、独立分工和里程碑双向导航', async ({ page }, testInfo) => {
  const account = process.env.NOCOBASE_E2E_ACCOUNT;
  const password = process.env.NOCOBASE_E2E_PASSWORD;
  test.skip(!account || !password, '需要能编辑已关联任务的测试账号');
  test.setTimeout(60000);
  const base = String(testInfo.project.use.baseURL).replace(/\/$/, '');
  const errors: string[] = [];
  const checkEvidence = async () => {
    if (process.env.PME_LEGACY_EVIDENCE !== '1') return;
    await expect(page.getByText('两类佐证尚未分开配置', { exact: false })).toHaveCount(2);
    await expect(page.locator('input[type="file"]')).toHaveCount(0);
  };
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(base + '/login');
  const accountInput = page.getByLabel(/用户名|Username or email/).first();
  await expect(accountInput.or(page.locator('.workspace-content'))).toBeVisible();
  if (await accountInput.isVisible()) {
    await accountInput.fill(account!);
    await page.locator('input[type="password"]').fill(password!);
    await page.getByRole('button', { name: /登录|Sign in/, exact: true }).click();
  }
  await expect(page.locator('.workspace-content')).toBeVisible();
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 160)); });
  const capture = async (name: string) => {
    await page.screenshot({ path: testInfo.outputPath(name + '.png'), animations: 'disabled' });
  };
  const checkNarrow = async (selector: string, name: string) => {
    const desktop = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    const region = page.locator(selector).first();
    await expect(region).toBeVisible();
    await expect.poll(() => region.evaluate((el) => {
      const bounds = el.getBoundingClientRect();
      return bounds.left >= -1 && bounds.right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
    await capture(name + '-mobile');
    await page.setViewportSize(desktop);
  };
  await page.goto(base + '/projects?view=grid');
  const title = page.locator('.project-card h2').first();
  await expect(title).toBeVisible();
  const project = await title.innerText();
  await capture('projects');
  await checkNarrow('.project-grid', 'projects');
  await title.click();
  await expect(page.locator('.project-heading h1')).toHaveText(project);
  const overview = page.locator('.delivery-strip');
  for (const label of ['项目负责人', '项目进度']) await expect(overview).toContainText(label);
  await expect(page.getByRole('button', { name: '项目任务', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '项目计划', exact: true })).toHaveCount(0);
  await capture('project');
  await checkNarrow('.delivery-strip', 'project');
  await page.locator('.back-link').click();
  await expect(title).toBeVisible();
  await page.goto(base + '/tasks?view=list');
  const table = page.locator('.task-table');
  await expect(table.locator('thead th')).toHaveText(['任务名称', '状态', '执行人', '计划完成', '里程碑']);
  const row = table.locator('tbody tr').filter({ has: page.locator('a[href*="#milestone-"]') }).first();
  const button = row.locator('.record-title');
  await expect(button).toBeVisible();
  const name = (await button.innerText()).replace(/^↳/, '').trim();
  await capture('tasks');
  await button.click();
  const detail = page.locator('.task-detail-drawer');
  for (const label of ['任务卡点', '执行人', '重要紧急程度', '任务进展（里程碑）'])
    await expect(detail).toContainText(label);
  await capture('task');
  const taskUrl = page.url();
  await expect(detail.locator('.work-blocker')).toBeInViewport();
  await expect(detail.locator('.people-grid')).toBeVisible();
  await checkNarrow('.task-brief', 'task');
  await detail.getByRole('button', { name: '关闭任务' }).click();
  await expect(page).toHaveURL(/\/tasks\?view=list$/);
  await button.click();
  await detail.locator('a[href*="#milestone-"]').click();
  await expect(page).toHaveURL(/#milestone-\d+$/);
  const milestone = page.locator(new URL(page.url()).hash);
  for (const label of ['关联任务', name])
    await expect(milestone).toContainText(label);
  await capture('milestone');
  await expect(milestone.locator('details')).toHaveAttribute('open', '');
  await checkNarrow(new URL(page.url()).hash, 'milestone');
  const milestoneUrl = page.url();
  await milestone.getByRole('button').filter({ hasText: name }).first().click();
  await expect(detail).toContainText(name);
  await expect(detail).toContainText('任务卡点');
  await detail.getByRole('button', { name: '关闭任务' }).click();
  await expect(page).toHaveURL(milestoneUrl);
  await page.goto(taskUrl);
  await detail.getByRole('button', { name: '编辑', exact: true }).click();
  const blocker = page.locator('[name="sample_blocker"]');
  await expect(blocker).toBeEditable();
  const initialBlocker = await blocker.inputValue();
  await blocker.fill('检查卡点输入，不保存');
  await expect(blocker).toHaveValue('检查卡点输入，不保存');
  await blocker.fill(initialBlocker);
  await expect(page.locator('[name="priority_level"] option')).toHaveText(['请选择重要紧急程度', '重要紧急', '重要不紧急', '紧急不重要', '不紧急不重要']);
  await expect(page.getByText('任务进展（里程碑）', { exact: true }).last()).toBeVisible();
  await expect(page.locator('[name="kanban_task_status_sort"], [name="remaining_days"]')).toHaveCount(0);
  await checkEvidence();
  await capture('task-edit');
  await page.goto(milestoneUrl);
  await milestone.locator('button[aria-label^="编辑"]').click();
  await expect(page.locator('[name="milestone_progress"]')).toBeEditable();
  await expect(page.locator('[name="actual_start_date"]')).toBeEditable();
  await checkEvidence();
  await capture('milestone-edit');
  expect(errors).toEqual([]);
});
