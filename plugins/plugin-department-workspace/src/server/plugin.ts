import type { Context } from '@nocobase/actions';
import { Plugin } from '@nocobase/server';

/** Compatibility provider for administrator checks used by other PME plugins. */
export default class DepartmentWorkspace extends Plugin {
  isSystemAdmin(ctx: Context) {
    return Boolean(ctx.state.currentRoles?.includes('root'));
  }
}
