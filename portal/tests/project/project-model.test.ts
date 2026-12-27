import { describe, it, expect } from 'vitest';
import {
  projectPriorities,
  defaultProjectPriority,
  normalizeProjectPriority,
  projectPriorityLabel,
} from '../../src/project/domain';
import {
  buildProjectPayload,
  projectPayloadFields,
  removedProjectFields,
} from '../../src/project/project-payload';

const allowAll = () => true;

describe('项目重要紧急程度四档', () => {
  it('项目使用新四档 key 与中文标签', () => {
    expect(projectPriorities).toEqual({
      important_urgent: '重要紧急',
      important_not_urgent: '重要不紧急',
      urgent_not_important: '紧急不重要',
      not_important_not_urgent: '不紧急不重要',
    });
    expect(Object.keys(projectPriorities)).toEqual([
      'important_urgent',
      'important_not_urgent',
      'urgent_not_important',
      'not_important_not_urgent',
    ]);
    expect(defaultProjectPriority).toBe('urgent_not_important');
    expect(projectPriorityLabel('important_not_urgent')).toBe('重要不紧急');
  });
  it('旧项目优先级值容错映射到新 key，未知值回退默认', () => {
    expect(normalizeProjectPriority('urgent')).toBe('important_urgent');
    expect(normalizeProjectPriority('high')).toBe('important_not_urgent');
    expect(normalizeProjectPriority('medium')).toBe('urgent_not_important');
    expect(normalizeProjectPriority('low')).toBe('not_important_not_urgent');
    expect(normalizeProjectPriority('important_urgent')).toBe('important_urgent');
    expect(normalizeProjectPriority('')).toBe(defaultProjectPriority);
    expect(normalizeProjectPriority(undefined)).toBe(defaultProjectPriority);
    expect(normalizeProjectPriority('bogus')).toBe(defaultProjectPriority);
    expect(projectPriorityLabel('high')).toBe('重要不紧急');
    expect(projectPriorityLabel(null)).toBe('紧急不重要');
  });
});

describe('项目 payload 构建', () => {
  const base = {
    project_name: ' 注液机精度改善 ',
    projectTypeId: 7,
    project_type: '设备改善',
    process_code: 'PME',
    region_code: 'C',
    project_source: '年度计划',
    project_owner_id: 3,
    order_id: null,
    requestId: 11,
    project_status: 'in_progress',
    priority_level: 'high',
    start_date: '2027-02-01',
    planned_end_date: '2027-03-01',
    actual_start_date: '2027-02-02',
    actual_end_date: null,
    budget_amount: 12000,
    project_background: '背景',
    project_objective: '目标',
    project_benefit: '收益',
    sample_criteria: '验收标准',
    sample_feedback: '返修意见',
    archived: false,
    project_progress: '50',
    sampleTeamId: 9,
    // Old project fields that must never be submitted.
    remark: '旧备注',
    sample_value: '旧价值',
    sample_blocker: '旧卡点',
    sample_forecast: '2027-02-20',
    customer: '旧需求方',
    customer_id: 5,
    sample_team: { id: 9 },
    owningDepartment: 1,
    owningDepartmentId: 2,
  };

  it('新建时提交允许的项目字段与新优先级，不再提交小组归属', () => {
    const payload = buildProjectPayload({
      values: base,
      dirtyFields: {},
      isCreate: true,
      allowed: allowAll,
    });
    for (const field of removedProjectFields) {
      expect(payload).not.toHaveProperty(field);
    }
    expect(payload).not.toHaveProperty('project_type');
    expect(payload.projectTypeId).toBe(7);
    expect(payload.project_name).toBe('注液机精度改善');
    expect(payload.priority_level).toBe('important_not_urgent');
    expect(payload.project_progress).toBeCloseTo(0.5);
    expect(payload.actual_start_date).toBe('2027-02-02');
    expect(payload.project_benefit).toBe('收益');
    expect(payload.sample_criteria).toBe('验收标准');
    expect(payload).not.toHaveProperty('sample_feedback');
    expect(projectPayloadFields).not.toContain('sample_feedback');
    expect(removedProjectFields).toContain('sample_feedback');
    expect(payload).not.toHaveProperty('sampleTeamId');
  });

  it('更新时只提交脏字段，不带 sampleTeamId、部门或已删除字段', () => {
    const payload = buildProjectPayload({
      values: { ...base, priority_level: 'medium', remark: '新备注' },
      dirtyFields: {
        priority_level: true,
        sampleTeamId: true,
        owningDepartmentId: true,
        remark: true,
        project_benefit: true,
      },
      isCreate: false,
      allowed: allowAll,
    });
    expect(payload).toEqual({
      priority_level: 'urgent_not_important',
      project_benefit: '收益',
    });
    expect(payload).not.toHaveProperty('sampleTeamId');
    expect(payload).not.toHaveProperty('owningDepartmentId');
    expect(payload).not.toHaveProperty('remark');
  });

  it('未获允许的字段不提交；空字符串归一化为 null', () => {
    const payload = buildProjectPayload({
      values: { ...base, project_name: '   ', process_code: '', priority_level: 'urgent' },
      dirtyFields: {},
      isCreate: true,
      allowed: (field) => field !== 'priority_level' && field !== 'budget_amount',
    });
    expect(payload).not.toHaveProperty('priority_level');
    expect(payload).not.toHaveProperty('budget_amount');
    expect(payload.project_name).toBeNull();
    expect(payload.process_code).toBeNull();
    expect(payload).not.toHaveProperty('sampleTeamId');
    expect(projectPayloadFields).toContain('projectTypeId');
    expect(projectPayloadFields).not.toContain('project_type');
    for (const field of removedProjectFields) {
      expect(projectPayloadFields as readonly string[]).not.toContain(field);
    }
  });
});
