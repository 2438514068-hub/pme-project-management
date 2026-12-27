import { expect, test } from '@playwright/test';
import { loadPortalE2EEnvironment, readPortalSession, requirePortalE2ECredentials, resolvePortalTestURL } from './support';

const environment = loadPortalE2EEnvironment();

test('任务列表分组可展开折叠，并在刷新后恢复账号配置', async ({ page }) => {
  const credentials = requirePortalE2ECredentials(environment);
  await page.goto(resolvePortalTestURL(environment, '/login'));
  await page.getByLabel(/用户名|Username or email/, { exact: true }).fill(credentials.account);
  await page.getByLabel(/密码|Password/, { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: /登录|Sign in/, exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/\/(?:login|signin)\/?$/);
  const session = await readPortalSession(page, environment);
  expect(session).toBeTruthy();
  const headers = { Authorization: `Bearer ${session!.token}`, ...(session!.role ? { 'X-Role': session!.role } : {}) };
  const endpoint = `${environment.apiURL}/spm_list_preferences`;
  const original = await page.request.post(`${endpoint}:read`, { headers, data: { scope: 'task-center' } });
  expect(original.ok()).toBeTruthy();
  const saved = await original.json();
  try {
    await page.goto(resolvePortalTestURL(environment, '/tasks?view=list&tf='));
    await page.getByRole('button', { name: /^分组(?:（\d+）)?$/ }).click();
    await page.getByRole('button', { name: '清空分组' }).click();
    await page.getByRole('button', { name: '添加分组' }).click();
    await page.getByLabel('分组 1 字段', { exact: true }).selectOption('region_code');
    await page.getByRole('button', { name: '应用分组' }).click();
    await expect(page.getByRole('button', { name: '应用分组' })).toBeHidden();
    await expect(page.getByRole('button', { name: '分组（1）', exact: true })).toBeVisible();
    const header = page.locator('.task-group-toggle').first();
    if (await header.count()) {
      await expect(header).toHaveAttribute('aria-expanded', 'true');
      await header.click();
      await expect(header).toHaveAttribute('aria-expanded', 'false');
      await page.getByRole('button', { name: '展开全部' }).click();
      await expect(header).toHaveAttribute('aria-expanded', 'true');
    }
    await page.reload();
    await page.getByRole('button', { name: '分组（1）', exact: true }).click();
    await expect(page.getByLabel('分组 1 字段', { exact: true })).toHaveValue('region_code');
    await page.getByRole('button', { name: '取消分组', exact: true }).click();
    await expect(page.getByRole('button', { name: '分组', exact: true })).toBeEnabled();
  } finally {
    const restored = await page.request.post(`${endpoint}:save`, { headers, data: { scope: 'task-center', group: saved.group ?? null } });
    expect(restored.ok()).toBeTruthy();
  }
});
