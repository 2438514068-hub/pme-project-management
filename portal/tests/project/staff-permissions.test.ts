import { describe, expect, it } from 'vitest';
import {
  auditActionLabel,
  auditChangeText,
  nextStaffAdminRole,
  normalizeImportSheet,
  roleLabelsOf,
  staffRoleFilters,
  staffRoleLabels,
  staffRecordInput,
} from '../../src/project/staff-format';
import { staffMessage } from '../../src/project/staff-api';

describe('人员权限导入与展示', () => {
  it('将中文模板表头规范为预览接口字段，并清理单元格首尾空白', () => {
    const result = normalizeImportSheet([
      { 姓名: ' 张三 ', 工号: ' 00123 ', 制程: 'CF', 区域: 'E', 备注: 'ignored' },
      { 姓名: '李四', 工号: '00124', 制程: 'CB', 区域: 'C', 备注: 'ignored' },
    ]);
    expect(result.error).toBe('');
    expect(result.rows).toEqual([
      { name: '张三', employeeNo: '00123', processCode: 'CF', regionCode: 'E' },
      { name: '李四', employeeNo: '00124', processCode: 'CB', regionCode: 'C' },
    ]);
  });

  it('兼容英文表头并忽略空行，但缺少必需列时阻止上传', () => {
    const english = normalizeImportSheet([
      { __EMPTY: 'x', employee_no: 'A-1', NAME: '王五', regionCode: 'N', process_code: 'PME' },
      { __EMPTY: '', employee_no: '', NAME: '', regionCode: '', process_code: '' },
    ]);
    expect(english.rows).toEqual([{ name: '王五', employeeNo: 'A-1', processCode: 'PME', regionCode: 'N' }]);
    expect(normalizeImportSheet([{ 姓名: '张三', 工号: '1', 制程: 'CF' }]).error).toContain('区域');
    expect(normalizeImportSheet([]).error).toContain('没有人员数据');
  });

  it('按经理或 PMO、制程负责人、制程-区域负责人顺序展示，不把未关联账号当成角色', () => {
    expect(staffRoleLabels.processSenior).toBe('制程负责人');
    expect(staffRoleLabels.regionSenior).toBe('制程-区域负责人');
    expect(roleLabelsOf({ adminRole: 'manager', processSenior: false, regionSenior: true })).toEqual(['经理', '制程-区域负责人']);
    expect(roleLabelsOf({ adminRole: 'pmo', processSenior: true, regionSenior: false })).toEqual(['PMO', '制程负责人']);
    expect(roleLabelsOf({ adminRole: null, processSenior: false, regionSenior: false })).toEqual([]);
    expect(staffRoleFilters.find((item) => item.value === 'processSenior')?.label).toBe('制程负责人');
    expect(staffRoleFilters.find((item) => item.value === 'regionSenior')?.label).toBe('制程-区域负责人');
    expect(staffRoleFilters.some((item) => item.label === '区域负责人')).toBe(false);
  });

  it('管理员身份由单一角色承载，取消已选身份后可重新选择，切换不会保留两个身份', () => {
    expect(nextStaffAdminRole(null, 'manager', true)).toBe('manager');
    expect(nextStaffAdminRole('manager', 'manager', false)).toBeNull();
    expect(nextStaffAdminRole('manager', 'pmo', true)).toBe('pmo');
    expect(nextStaffAdminRole('pmo', 'manager', false)).toBe('pmo');
  });

  it('授权记录只概括真实变更的角色、启停状态与账号', () => {
    const base = {
      name: '张三',
      employeeNo: '00123',
      processCode: 'CF',
      regionCode: 'E',
      adminRole: null,
      processSenior: true,
      regionSenior: false,
      active: true,
      userId: null,
    };
    const text = auditChangeText({
      action: 'update',
      beforeData: base,
      afterData: { ...base, adminRole: 'manager', active: false, userId: '42' },
    });
    expect(text).toContain('管理员身份：未授予 → 经理');
    expect(text).toContain('启用状态：否');
    expect(text).toContain('已关联系统账号');
    expect(text).not.toContain('制程负责人');
    expect(text).not.toContain('区域负责人');
    expect(auditChangeText({ action: 'update', beforeData: base, afterData: { ...base, regionSenior: true } })).toBe('制程-区域负责人：是');
    expect(auditChangeText({ action: 'link', beforeData: base, afterData: { ...base, accountUsername: 'zhangsan' } })).toContain('zhangsan');
    expect(
      auditChangeText({ action: 'update', beforeData: { ...base, adminRole: 'manager' }, afterData: { ...base, adminRole: 'pmo' } }),
    ).toBe('管理员身份：经理 → PMO');
    expect(
      auditChangeText({ action: 'update', beforeData: { ...base, adminRole: 'pmo' }, afterData: { ...base, adminRole: null } }),
    ).toBe('管理员身份：PMO → 未授予');
    expect(auditActionLabel('import_update')).toBe('导入更新资料');
  });

  it('把服务端错误代码和重复工号转换为直接可操作的中文反馈', () => {
    expect(staffMessage('This portal account is already linked to another staff record')).toContain('已关联其他人员');
    expect(staffMessage('Duplicate employee number (first at row 9)')).toBe('工号重复，首次出现在第 9 行');
    expect(staffMessage('NocoBase request failed (403)')).toContain('没有人员权限管理权限');
    expect(staffMessage('Employee number already exists')).toContain('工号已存在');
    expect(staffMessage('Invalid staff admin role')).toContain('经理和 PMO 只能选择一种');
  });

  it('启停或保存既有人员时保留记录 id，不能误走新增分支', () => {
    const input = staffRecordInput({
      id: '11',
      name: '张三',
      employeeNo: '00123',
      username: '00123',
      userId: null,
      processCode: 'CF',
      regionCode: 'E',
      adminRole: 'manager',
      processSenior: true,
      regionSenior: false,
      active: true,
      updatedBy: '1',
      createdAt: '',
      updatedAt: '',
      accountUsername: null,
      accountNickname: null,
    });
    expect(input).toMatchObject({ id: '11', employeeNo: '00123', adminRole: 'manager', active: true });
  });
});
