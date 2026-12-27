import { expect, test } from '@playwright/test';
import { loadPortalE2EEnvironment, requirePortalE2ECredentials, resolvePortalTestURL } from './support';

const environment = loadPortalE2EEnvironment();

test('任务详情抽屉可通过滚轮访问底部内容并返回顶部', async ({ page }) => {
  const credentials = requirePortalE2ECredentials(environment);
  await page.goto(resolvePortalTestURL(environment, '/login'));
  await page.getByLabel(/用户名|Username or email/, { exact: true }).fill(credentials.account);
  await page.getByLabel(/密码|Password/, { exact: true }).fill(credentials.password);
  await page.getByRole('button', { name: /登录|Sign in/, exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/\/(?:login|signin)\/?$/);
  await page.goto(resolvePortalTestURL(environment, '/tasks?view=list'));
  const task = page.locator('tr .task-name-cell .record-title').first();
  await expect(task).toBeVisible();
  await task.click();
  await page.setViewportSize({ width: 390, height: 400 });
  const scroll = page.getByRole('region', { name: '任务详情内容' });
  await expect(scroll).toBeVisible();
  await expect.poll(() => scroll.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
  await scroll.hover({ position: { x: 100, y: 100 } });
  await page.mouse.wheel(0, 500);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await page.mouse.wheel(0, 100000);
  await expect(page.locator('.task-detail-drawer .record-audit')).toBeInViewport();
  await page.mouse.wheel(0, -100000);
  await expect.poll(() => scroll.evaluate(el => el.scrollTop)).toBe(0);
  await page.getByRole('button', { name: '关闭任务' }).click();
  await expect(scroll).toBeHidden();
});
