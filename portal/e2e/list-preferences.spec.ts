import { expect, test, type Page } from '@playwright/test';
import { loadPortalE2EEnvironment, readPortalSession, requirePortalE2ECredentials, resolvePortalTestURL } from './support';

const environment = loadPortalE2EEnvironment();

async function signIn(page: Page, account: string, password: string) {
  await page.goto(resolvePortalTestURL(environment, '/login'));
  await page.getByLabel(/用户名|Username or email/, { exact: true }).fill(account);
  await page.getByLabel(/密码|Password/, { exact: true }).fill(password);
  await page.getByRole('button', { name: /登录|Sign in/, exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/\/(?:login|signin)\/?$/);
}

test('高级筛选与排序随账号跨会话同步并可一键恢复默认', async ({ page, browser }) => {
  const credentials = requirePortalE2ECredentials(environment);
  await signIn(page, credentials.account, credentials.password);
  const session = await readPortalSession(page, environment);
  expect(session).toBeTruthy();
  const headers = { Authorization: `Bearer ${session!.token}`, ...(session!.role ? { 'X-Role': session!.role } : {}) };
  const endpoint = `${environment.apiURL}/spm_list_preferences`;
  const original = await page.request.post(`${endpoint}:read`, { headers, data: { scope: 'task-center' } });
  expect(original.ok()).toBeTruthy();
  const saved = await original.json();
  const route = resolvePortalTestURL(environment, '/tasks?view=list');
  try {
    await page.goto(route);
    await page.getByRole('button', { name: /高级筛选/ }).click();
    await page.getByRole('button', { name: '清空条件', exact: true }).click();
    await page.getByRole('button', { name: '添加条件' }).click();
    await page.getByLabel('条件 1 字段', { exact: true }).selectOption('task_name');
    await page.getByLabel('条件 1 的值', { exact: true }).fill('E2E-个人筛选');
    await page.getByRole('button', { name: '应用筛选' }).click();
    await expect(page.getByRole('button', { name: '应用筛选' })).toBeHidden();
    await page.getByRole('button', { name: /高级排序/ }).click();
    await page.getByRole('button', { name: '清空排序', exact: true }).click();
    await page.getByRole('button', { name: '添加排序', exact: true }).click();
    await page.getByLabel('排序 1 字段', { exact: true }).selectOption('task_name');
    await page.getByRole('group', { name: '排序 1 方向' }).getByRole('button', { name: '降序' }).click();
    await page.getByRole('button', { name: '应用排序' }).click();
    await expect(page.getByRole('button', { name: '应用排序' })).toBeHidden();

    const independent = await browser.newContext();
    try {
      const second = await independent.newPage();
      await signIn(second, credentials.account, credentials.password);
      await second.goto(route);
      await second.getByRole('button', { name: /高级筛选/ }).click();
      await expect(second.getByLabel('条件 1 的值', { exact: true })).toHaveValue('E2E-个人筛选');
      await second.getByRole('button', { name: '取消', exact: true }).click();
      await second.getByRole('button', { name: /高级排序/ }).click();
      await expect(second.getByLabel('排序 1 字段', { exact: true })).toHaveValue('task_name');
      await expect(second.getByRole('group', { name: '排序 1 方向' }).getByRole('button', { name: '降序' })).toHaveAttribute('aria-pressed', 'true');
      await second.getByRole('button', { name: '取消', exact: true }).click();
      await second.getByRole('button', { name: '恢复默认', exact: true }).click();
      await expect(second.getByRole('button', { name: '高级筛选', exact: true })).toBeEnabled();
      await expect(second.getByRole('button', { name: '高级排序', exact: true })).toBeEnabled();
    } finally { await independent.close(); }
    await page.reload();
    await expect(page.getByRole('button', { name: '高级筛选', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: '高级排序', exact: true })).toBeEnabled();
  } finally {
    const restored = await page.request.post(`${endpoint}:save`, { headers, data: { scope: 'task-center', filter: saved.filter, sort: saved.sort, group: saved.group ?? null } });
    expect(restored.ok()).toBeTruthy();
  }
});
