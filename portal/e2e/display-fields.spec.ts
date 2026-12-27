import { expect, test, type Page } from '@playwright/test';
import { loadPortalE2EEnvironment, requirePortalE2ECredentials, resolvePortalTestURL } from './support';

const environment = loadPortalE2EEnvironment();

async function signIn(page: Page, account: string, password: string) {
  await page.goto(resolvePortalTestURL(environment, '/login'));
  await page.getByLabel(/用户名|Username or email/, { exact: true }).fill(account);
  await page.getByLabel(/密码|Password/, { exact: true }).fill(password);
  await page.getByRole('button', { name: /登录|Sign in/, exact: true }).click();
  await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/\/(?:login|signin)\/?$/);
}

async function openFields(page: Page) {
  await page.getByRole('button', { name: /显示字段/ }).click();
  await expect(page.getByRole('button', { name: '应用显示' })).toBeVisible();
}

test('个人显示字段保存到账号，并可在独立浏览器会话恢复', async ({ page, browser }) => {
  const credentials = requirePortalE2ECredentials(environment);
  await signIn(page, credentials.account, credentials.password);
  await page.goto(resolvePortalTestURL(environment, '/tasks?view=list'));
  await openFields(page);
  const first = page.locator('.display-fields-row input:checked:not(:disabled)').first();
  await expect(first).toBeVisible();
  const label = (await first.locator('xpath=..').textContent())!.trim();
  await first.uncheck();
  await page.getByRole('button', { name: '应用显示' }).click();
  await expect(page.getByRole('button', { name: '应用显示' })).toBeHidden();
  await page.reload();
  await openFields(page);
  const field = page.getByRole('checkbox', { name: label, exact: true });
  await expect(field).not.toBeChecked();
  await field.check();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await openFields(page);
  await expect(field).not.toBeChecked();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  const independent = await browser.newContext();
  try {
    const otherPage = await independent.newPage();
    await signIn(otherPage, credentials.account, credentials.password);
    await otherPage.goto(resolvePortalTestURL(environment, '/tasks?view=list'));
    await openFields(otherPage);
    await expect(otherPage.getByRole('checkbox', { name: label, exact: true })).not.toBeChecked();
  } finally { await independent.close(); }
  await openFields(page);
  await field.check();
  await page.getByRole('button', { name: '应用显示' }).click();
  await expect(page.getByRole('button', { name: '应用显示' })).toBeHidden();
  await openFields(page);
  await expect(field).toBeChecked();
  await page.getByRole('button', { name: '取消', exact: true }).click();
});
