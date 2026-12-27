import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  employeeNoOf,
  sameStaffProfile,
  validateStaffImport,
  validateStaffProfile,
  validateStaffRoles,
} from '../staff-policy';
import { TeamError } from '../policy';

test('staff profile trims fields and validates all four administrative values', () => {
  assert.deepEqual(validateStaffProfile({ name: ' 张三 ', employeeNo: ' 00123 ', processCode: 'CF', regionCode: 'E' }), {
    name: '张三',
    employeeNo: '00123',
    processCode: 'CF',
    regionCode: 'E',
  });
  assert.equal(employeeNoOf(null), '');
  for (const input of [
    { name: '', employeeNo: '1', processCode: 'CF', regionCode: 'E' },
    { name: '张三', employeeNo: '', processCode: 'CF', regionCode: 'E' },
    { name: '张三', employeeNo: '含 空格', processCode: 'CF', regionCode: 'E' },
    { name: '张三', employeeNo: '1', processCode: 'cb', regionCode: 'E' },
    { name: '张三', employeeNo: '1', processCode: 'CF', regionCode: 'X' },
  ]) {
    assert.throws(() => validateStaffProfile(input), TeamError);
  }
});

test('staff roles require an explicit manager or PMO choice and strict boolean flags', () => {
  assert.deepEqual(validateStaffRoles({ adminRole: 'manager', processSenior: false, regionSenior: true }), {
    adminRole: 'manager',
    processSenior: false,
    regionSenior: true,
  });
  assert.deepEqual(validateStaffRoles({ adminRole: 'pmo', processSenior: true, regionSenior: false }), {
    adminRole: 'pmo',
    processSenior: true,
    regionSenior: false,
  });
  assert.deepEqual(validateStaffRoles({ adminRole: null, processSenior: false, regionSenior: false }), {
    adminRole: null,
    processSenior: false,
    regionSenior: false,
  });
  for (const invalid of [
    { adminRole: 'admin', processSenior: false, regionSenior: false },
    { adminRole: 'manager,pmo', processSenior: false, regionSenior: false },
    { adminRole: undefined, processSenior: false, regionSenior: false },
    { processSenior: false, regionSenior: false },
    { adminRole: 'manager', portalAdmin: false, processSenior: false, regionSenior: false },
    { portalAdmin: true, processSenior: false, regionSenior: false },
    { adminRole: 'manager', processSenior: 'true', regionSenior: false },
    { adminRole: 'pmo', processSenior: true },
  ]) {
    assert.throws(() => validateStaffRoles(invalid), TeamError);
  }
});

test('import validation reports physical worksheet rows and keeps valid records separate from errors', () => {
  const result = validateStaffImport([
    { name: ' 张三 ', employeeNo: '00123', processCode: 'CF', regionCode: 'E' },
    { name: '重复人员', employeeNo: '00123', processCode: 'CB', regionCode: 'C' },
    { name: '', employeeNo: '00125', processCode: 'CB', regionCode: 'N' },
    { name: '李四', employeeNo: '00126', processCode: 'CB', regionCode: 'N' },
  ]);
  assert.deepEqual(
    result.records.map(({ name, employeeNo, row }) => ({ name, employeeNo, row })),
    [
      { name: '张三', employeeNo: '00123', row: 2 },
      { name: '李四', employeeNo: '00126', row: 5 },
    ],
  );
  assert.deepEqual(result.errors, [
    { row: 3, employeeNo: '00123', message: 'Duplicate employee number (first at row 2)' },
    { row: 4, employeeNo: '00125', message: 'Name is required' },
  ]);
});

test('import rejects empty worksheets and batches over 5000 rows', () => {
  assert.throws(() => validateStaffImport([]), /has no data rows/);
  assert.throws(() => validateStaffImport(new Array(5001).fill({})), /at most 5000/);
});

test('same staff profile compares all four normalized identity fields', () => {
  const base = { name: '张三', employeeNo: '00123', processCode: 'CF', regionCode: 'E' };
  assert.equal(sameStaffProfile(base, { ...base }), true);
  assert.equal(sameStaffProfile(base, { ...base, regionCode: 'C' }), false);
  assert.equal(sameStaffProfile(base, { ...base, employeeNo: '00124' }), false);
});
