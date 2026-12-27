import { authProvider } from '@nocobase/portal-sdk/auth';
import { clearAcl, type AclIdentity } from '@nocobase/portal-sdk/acl';
import { nocobaseClient } from '@nocobase/portal-sdk/client';

async function selectTeamRole(afterLogin = false) {
  if (!afterLogin && nocobaseClient.getRole()) return;
  const identity = (await authProvider.getIdentity?.()) as AclIdentity | null;
  const roles = identity?.roles ?? [];
  if (roles.some(({ name }) => ['root', 'admin'].includes(name))) return;
  const role = ['r_sample_project_admin', 'r_sample_project_lead', 'r_sample_project_member'].find((name) =>
    roles.some((available) => available.name === name)
  );
  if (role) {
    // Use only server-attached roles and the SDK session. Never persist a role membership.
    nocobaseClient.setRole(role);
    clearAcl();
  }
}

export const projectAuthProvider: typeof authProvider = {
  ...authProvider,
  async login(params) {
    const result = await authProvider.login(params);
    if (result.success) await selectTeamRole(true);
    return result;
  },
  async check(params) {
    const result = await authProvider.check(params);
    if (result.authenticated) await selectTeamRole();
    return result;
  },
};
