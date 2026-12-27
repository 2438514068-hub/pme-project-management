import { describe, expect, it } from 'vitest';
import { normalizeDate, parseImportRows, type ImportLookup } from '../../src/project/w1import';

const lookup: ImportLookup = {
  types: [
    { id: 1, name: '数字化项目', code: 'DIGITAL' },
    { id: 2, name: '研发样品', code: 'RD_SAMPLE' },
  ],
  departments: [
    { id: 10, title: '样品部', node_type: 'department' },
    { id: 20, title: '品质部', node_type: 'department' },
  ],
  users: [{ id: 1, nickname: 'Super Admin', username: 'nocobase', email: 'admin@nocobase.com' }],
};

describe('normalizeDate', () => {
  it('accepts common date styles', () => {
    expect(normalizeDate('2027/2/5')).toBe('2027-02-05');
    expect(normalizeDate('2027-02-05')).toBe('2027-02-05');
    expect(normalizeDate('2027年2月5日')).toBe('2027-02-05');
    expect(normalizeDate(new Date(2027, 0, 9))).toBe('2027-01-09');
  });
  it('rejects invalid input', () => {
    expect(normalizeDate('')).toBeNull();
    expect(normalizeDate('下周')).toBeNull();
    expect(normalizeDate('2027/13/40')).toBeNull();
    expect(normalizeDate('2027/2/30')).toBe('2027-02-30');
  });
});

describe('parseImportRows', () => {
  it('maps a valid row to request values', () => {
    const plan = parseImportRows(
      [
        {
          项目名称: '散热壳体样品',
          项目类型: '研发样品',
          所属部门: '样品部',
          项目负责人: 'Super Admin',
          计划开始日期: '2027/2/1',
          计划完成日期: '2027/8/31',
          '预算金额（元）': '180,000',
          背景与必要性: '客户需求',
          项目目标: '完成样件',
          主要交付物: '图纸',
        },
      ],
      lookup,
    );
    expect(plan.errors).toHaveLength(0);
    expect(plan.records).toHaveLength(1);
    expect(plan.records[0].values).toMatchObject({
      title: '散热壳体样品',
      projectTypeId: 2,
      departmentId: 10,
      ownerId: 1,
      planned_start_date: '2027-02-01',
      planned_end_date: '2027-08-31',
      budget_estimate: 180000,
    });
  });

  it('reports unknown dictionary values and invalid date order', () => {
    const plan = parseImportRows(
      [
        {
          项目名称: '错误样例',
          项目类型: '不存在的类型',
          所属部门: '品质部',
          计划开始日期: '2027/9/1',
          计划完成日期: '2027/8/1',
        },
      ],
      lookup,
    );
    expect(plan.records).toHaveLength(0);
    expect(plan.errors[0].row).toBe(2);
    expect(plan.errors[0].message).toContain('未在字典中');
    expect(plan.errors[0].message).toContain('不能晚于');
  });

  it('rejects rows without a project name', () => {
    const plan = parseImportRows([{ 项目名称: '   ', 项目类型: '研发样品' }], lookup);
    expect(plan.records).toHaveLength(0);
    expect(plan.errors[0].message).toBe('项目名称不能为空');
  });
});
