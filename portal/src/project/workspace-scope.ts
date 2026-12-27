export const processOptions = { PME: 'PME', CF: 'CF', CB: 'CB', 'M/P': 'M/P' } as const;
export const regionOptions = { C: 'C', E: 'E', N: 'N', Q: 'Q' } as const;

export type WorkspaceScope = { processCode: string; regionCode: string };
export const emptyWorkspaceScope: WorkspaceScope = { processCode: '', regionCode: '' };

export function usesAdvancedListFilters(pathname: string): boolean {
  return /^\/(projects|tasks|mine|schedule)(?:\/|$)/.test(pathname);
}

function optionValue(options: Record<string, string>, value: unknown) {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(options, value) ? value : '';
}

export function normalizeWorkspaceScope(value: unknown): WorkspaceScope {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    processCode: optionValue(processOptions, raw.processCode),
    regionCode: optionValue(regionOptions, raw.regionCode),
  };
}

// Server authorization decides which projects are visible; these filters only narrow the
// current view by the project's 制程/区域 (tasks and sub-tables inherit from their project).
const paths: Record<string, { process: string; region: string }> = {
  spm_projects: { process: 'process_code', region: 'region_code' },
  spm_project_tasks: { process: 'project.process_code', region: 'project.region_code' },
  spm_project_milestones: { process: 'project.process_code', region: 'project.region_code' },
  spm_project_stages: { process: 'project.process_code', region: 'project.region_code' },
  spm_work_packages: { process: 'project.process_code', region: 'project.region_code' },
  spm_deliverables: { process: 'project.process_code', region: 'project.region_code' },
  spm_project_risks: { process: 'project.process_code', region: 'project.region_code' },
  spm_project_members: { process: 'project.process_code', region: 'project.region_code' },
  spm_project_kpis: { process: 'project.process_code', region: 'project.region_code' },
  spm_change_logs: { process: 'project.process_code', region: 'project.region_code' },
  spm_change_requests: { process: 'project.process_code', region: 'project.region_code' },
};

export function workspaceScopeFilter(resource: string, scope: WorkspaceScope): Record<string, string> {
  const fields = paths[resource];
  const filter: Record<string, string> = {};
  if (fields?.process && scope.processCode) filter[fields.process] = scope.processCode;
  if (fields?.region && scope.regionCode) filter[fields.region] = scope.regionCode;
  return filter;
}
