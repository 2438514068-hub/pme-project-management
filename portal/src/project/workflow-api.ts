import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export type WorkflowNode = {
  id: string;
  caseId: string;
  stage: 'senior' | 'project_owner';
  assigneeId: string;
  status: 'pending' | 'approved' | 'rejected' | 'transferred';
  canAct?: boolean;
  needsRecovery?: boolean;
  canRecover?: boolean;
  eligibleTransferIds?: string[];
  decisionComment?: string;
  decidedAt?: string;
};

export type TaskApprovalCase = {
  id: string;
  caseNo: string;
  projectId: string;
  projectName?: string;
  taskId: string;
  taskName?: string;
  kind: 'change' | 'completion';
  reason: string;
  applicantId: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  beforeData?: Record<string, unknown>;
  requestedData: Record<string, unknown>;
  createdAt: string;
  decidedAt?: string;
  nodes: WorkflowNode[];
  todoNodeIds: string[];
};

export type MilestoneRequest = {
  id: string;
  requestNo: string;
  projectId: string;
  projectName?: string;
  milestoneId: string;
  milestoneName?: string;
  currentOwnerId?: string;
  reason: string;
  applicantId: string;
  approverId: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  beforeData?: Record<string, unknown>;
  requestedData: Record<string, unknown>;
  createdAt: string;
  decidedAt?: string;
  todo?: boolean;
  needsRecovery?: boolean;
  canRecover?: boolean;
  eligibleTransferIds?: string[];
};

export type WorkflowAccount = { id: string; name: string; employee_no?: string };

export async function workflowAction<T>(action: string, input: object = {}) {
  return nocobaseClient.action<T>('spm_workflows', action, {
    method: 'POST',
    body: input,
  });
}

export function useWorkflowQuery<T>(action: string, enabled = true) {
  return useQuery<T>({
    queryKey: ['workflow', action],
    queryFn: async () => {
      return workflowAction<T>(action);
    },
    enabled,
  });
}

export function useWorkflowMutation<TInput extends object>(action: string) {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, TInput>({
    mutationFn: async (values) => workflowAction(action, values),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['workflow'] });
    },
  });
}

export const workflowApi = {
  projectCreate: (values: object) => workflowAction('projectCreate', values),
  taskSubmit: (values: object) => workflowAction('taskSubmit', values),
  milestoneSubmit: (values: object) => workflowAction('milestoneSubmit', values),
};

