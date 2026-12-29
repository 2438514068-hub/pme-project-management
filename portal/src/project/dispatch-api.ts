import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export type DispatchAccount = {
  id: number;
  name: string;
  username: string;
  employeeNo: string;
  processCode: string;
  regionCode: string;
  adminRole: 'manager' | 'pmo' | null;
  processSenior: boolean;
  regionSenior: boolean;
};

export type DispatchProject = {
  id: number;
  projectName: string;
  projectNo?: string;
  projectStatus?: string;
  priorityLevel?: string;
  processCode?: string;
  regionCode?: string;
  ownerId: number | null;
  ownerName?: string | null;
  deputyOwnerId?: number | null;
  deputyOwnerName?: string | null;
  registered: boolean;
  ownerEligible: boolean;
  eligibleReceiverIds: number[];
  isOwner: boolean;
  isMember: boolean;
  canManageDispatch: boolean;
  startDate?: string;
  plannedEndDate?: string;
  actualStartDate?: string;
  actualEndDate?: string;
  budgetAmount?: number | string;
  projectSource?: string;
};

export type ProjectDispatchRequest = {
  id: number;
  requestNo: string;
  applicantId: number;
  applicantName?: string;
  requestedData: Record<string, unknown>;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  decisionComment?: string;
  deciderName?: string;
  decidedById?: number | string | null;
  projectId?: number | null;
  createdAt: string;
  decidedAt?: string;
  canDecide: boolean;
  canWithdraw: boolean;
  canResubmit: boolean;
};

export type ProjectDispatchRecord = {
  id: number;
  projectId: number;
  recipientId: number;
  recipientName?: string;
  assignedByName?: string;
  previousRecipientId?: number | null;
  kind: string;
  reason?: string;
  active: boolean;
  createdAt: string;
  endedAt?: string;
};

export type TaskDispatchRecord = {
  id: number;
  batchNo: string;
  projectId: number;
  taskId: number;
  taskName?: string;
  taskStatus?: string;
  projectName?: string;
  recipientId: number;
  recipientName?: string;
  taskOwnerId: number | null;
  taskOwnerName?: string | null;
  deputyOwnerId: number | null;
  deputyOwnerName?: string | null;
  assignerId: number;
  assignerName?: string;
  assignerKind?: string;
  note?: string;
  status: 'active' | 'revoked';
  createdAt: string;
  revokeReason?: string;
  revokedAt?: string;
  canRevoke: boolean;
};

export type DispatchState = {
  actor: {
    id: number;
    name: string;
    processCode: string;
    regionCode: string;
    adminRole: 'manager' | 'pmo' | null;
    processSenior: boolean;
    regionSenior: boolean;
  };
  canManageProjects: boolean;
  canInitiateProject: boolean;
  accounts: DispatchAccount[];
  projects: DispatchProject[];
  projectDispatches: ProjectDispatchRecord[];
  requests: ProjectDispatchRequest[];
  taskDispatches: TaskDispatchRecord[];
  todo: {
    pendingProjectRequests: number;
    receivedProjects: number;
    dispatchedTasks: number;
    assignedTasks: number;
  };
};

export async function dispatchAction<T>(action: string, input: object = {}): Promise<T> {
  return nocobaseClient.action<T>('spm_dispatch', action, { method: 'POST', body: input });
}

export function useDispatchState(enabled = true) {
  return useQuery<DispatchState>({
    queryKey: ['dispatch', 'state'],
    queryFn: () => dispatchAction<DispatchState>('state'),
    enabled,
    retry: false,
  });
}

export function useDispatchMutation<TInput extends object>(action: string) {
  const queryClient = useQueryClient();
  return useMutation<unknown, Error, TInput>({
    mutationFn: (input) => dispatchAction(action, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['dispatch'] }),
        queryClient.invalidateQueries({ queryKey: ['project-app'] }),
        queryClient.invalidateQueries({ queryKey: ['workflow'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
      ]);
    },
  });
}

export function errorOf(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请重试';
}


