import { useGetIdentity } from '@refinedev/core';
import { useRecords } from '../data';
import type { Id, Project } from '../domain';
import { eq, type Entity } from './types';

/** Project owners, active collaborators and administrators can report; the KPI owner confirms the contribution. */
export function useContributionAccess(project?: Project) {
  const identity = useGetIdentity<{ id?: Id; roles?: Array<{ name?: string }> }>();
  const uid = identity.data?.id == null ? '' : String(identity.data.id);
  const admin = Boolean(identity.data?.roles?.some((role) => role.name === 'root' || role.name === 'admin'));
  const projectOwner = Boolean(uid && project?.project_owner_id != null && String(project.project_owner_id) === uid);
  const memberships = useRecords<Entity>('spm_project_members', {
    enabled: Boolean(project?.id && uid && !admin && !projectOwner),
    filters: [eq('project_id', project?.id), eq('employee_id', uid)],
    allPages: true,
    scope: 'record',
  });
  const activeMember = Boolean(memberships.data?.data.some((member) => member.leave_date == null));
  return {
    error: identity.error?.message || memberships.error?.message,
    ready: Boolean(identity.data) && !memberships.isLoading,
    uid,
    admin,
    allowed: Boolean(project && uid && (admin || projectOwner || activeMember)),
    canEdit: (link: Entity | undefined) =>
      Boolean(link && uid && (admin || String((link.kpi as Entity | undefined)?.ownerId ?? '') === uid)),
  };
}
