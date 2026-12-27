import type { Id, Person } from '../domain';
export const S = {
  kpis: 'spm_kpis',
  links: 'spm_project_kpis',
  updates: 'spm_kpi_updates',
  stages: 'spm_project_stages',
  packages: 'spm_work_packages',
  deliveries: 'spm_deliverables',
  files: 'spm_deliverable_files',
  risks: 'spm_project_risks',
  changes: 'spm_change_logs',
} as const;
export interface Entity {
  id: Id;
  title?: string;
  project_id?: Id;
  departmentId?: Id;
  ownerId?: Id;
  owner?: Person;
  department?: { id: Id; title: string };
  stageId?: Id;
  workPackageId?: Id;
  deliverableId?: Id;
  kpiId?: Id;
  year?: number;
  departmentLevel?: number;
  status?: string;
  progress?: number;
  achievement?: number;
  weight?: number;
  target_value?: string;
  actual_value?: string;
  agreement_note?: string;
  report_date?: string;
  start_date?: string;
  due_date?: string;
  order_no?: number;
  expected_delivery?: string;
  acceptance_criteria?: string;
  description?: string;
  external_url?: string;
  submitted_date?: string;
  review_status?: string;
  review_note?: string;
  reviewed_at?: string;
  reviewer?: Person;
  severity?: string;
  strategy?: string;
  kpi?: Entity;
  project?: { id: Id; project_name: string };
  createdAt?: string;
  actor?: Person;
  resource?: string;
  action?: string;
  before_values?: Record<string, unknown>;
  after_values?: Record<string, unknown>;
  changed_fields?: string[];
  snapshot?: Record<string, unknown>;
  kind?: string;
  notification_status?: string;
  notification_reason?: string;
  filename?: string;
  url?: string;
  extname?: string;
  [key: string]: unknown;
}
export const labels: Record<string, string> = {
  planned: '未开始',
  in_progress: '进行中',
  completed: '已完成',
  paused: '已暂停',
  draft: '准备中',
  submitted: '已提交',
  open: '待处理',
  mitigating: '应对中',
  closed: '已关闭',
  pending: '待查看',
  seen: '已查看',
  low: '低',
  medium: '中',
  high: '高',
  sent: '已通知',
  failed: '通知失败',
  no_recipients: '无有效主管',
  create: '新增',
  update: '修改',
  contribution: '项目贡献',
  kpi: 'KPI填报',
};
export const fieldLabels: Record<string, string> = {
  title: '名称',
  project_name: '项目名称',
  task_name: '任务名称',
  task_status: '任务状态',
  task_progress: '任务进度',
  owner_id: '责任人',
  ownerId: '负责人',
  start_date: '开始日期',
  due_date: '截止日期',
  description_text: '任务说明',
  workPackageId: '工作包',
  predecessorId: '前置任务',
  target_value: '目标',
  actual_value: '实际达成',
  achievement: '人工达成率',
  weight: '权重',
  agreement_note: '人工确认说明',
  report_date: '填报日期',
  progress: '进度',
  status: '状态',
  stageId: '阶段',
  description: '描述',
  strategy: '应对策略',
  severity: '影响程度',
  review_status: '主管查看',
  review_note: '主管意见',
  expected_delivery: '交付要求',
  acceptance_criteria: '交付标准',
  external_url: '交付链接',
  submitted_date: '提交日期',
  metric_definition: '指标口径',
  year: '年度',
  departmentId: '归口部门',
  departmentLevel: '部门级别',
  parentKpiId: '上级指标',
  active: '启用',
  project_type: '项目类型',
  project_source: '项目来源',
};
export const eq = (field: string, value: unknown) => ({
  field,
  operator: 'eq' as const,
  value,
});
export const percent = (value: unknown) =>
  `${Number(value || 0)
    .toFixed(1)
    .replace(/\.0$/, '')}%`;
