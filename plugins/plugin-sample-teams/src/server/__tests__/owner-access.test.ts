import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Database } from '@nocobase/database';
import { canAccessTask, canManageProject, isTaskOwner, resolveStaffAccess, type RosterProfile } from '../owner-access';

type Row = Record<string, unknown>;

function fakeDb(profile: Row | null, projects: Row[], tasks: Row[]) {
  const dbRow = profile
    ? {
        id: profile.id,
        name: profile.name,
        employee_no: profile.employeeNo,
        username: profile.username,
        user_id: profile.userId,
        process_code: profile.processCode,
        region_code: profile.regionCode,
        admin_role: profile.adminRole ?? null,
        process_senior: profile.processSenior ? 1 : 0,
        region_senior: profile.regionSenior ? 1 : 0,
        active: profile.active ? 1 : 0,
      }
    : null;
  return {
    sequelize: {
      query: async (sql: string) => {
        assert.match(sql, /spm_staff_permissions/);
        assert.match(sql, /spm_staff_permissions/);
        return [[dbRow], []];
      },
    },
    getRepository(name: string) {
      return {
        find: async (options: { filter?: { $or?: Array<Record<string, unknown>> } }) => {
          if (name === 'spm_projects') {
            return projects.map((project) => ({ toJSON: () => project }));
          }
          assert.equal(name, 'spm_project_tasks');
          assert.ok(options.filter?.$or);
          return tasks
            .filter((task) => options.filter!.$or!.some((part) => {
              const [field, value] = Object.entries(part)[0];
              return String(task[field]) === String(value);
            }))
            .map((task) => ({ get: (field: string) => task[field] }));
        },
      };
    },
  } as unknown as Database;
}

const projects = [
  { id: '1', project_owner_id: '9', process_code: 'CF', region_code: 'C' },
  { id: '2', project_owner_id: '9', process_code: 'CF', region_code: 'E' },
  { id: '3', project_owner_id: '9', process_code: 'CB', region_code: 'C' },
  { id: '4', project_owner_id: '5', process_code: 'CF', region_code: 'C' },
];
const tasks = [
  { id: '11', project_id: '3', owner_id: '6', task_owner_id: null, deputy_owner_id: null },
  { id: '12', project_id: '3', owner_id: null, task_owner_id: '6', deputy_owner_id: null },
  { id: '13', project_id: '3', owner_id: null, task_owner_id: null, deputy_owner_id: '6' },
  { id: '14', project_id: '3', owner_id: '9', task_owner_id: null, deputy_owner_id: null },
];
const profile = (patch: Partial<RosterProfile>): RosterProfile => ({
  id: '1',
  name: '测试人员',
  employeeNo: 'U6',
  username: 'U6',
  userId: '6',
  processCode: 'CF',
  regionCode: 'C',
  adminRole: null,
  processSenior: false,
  regionSenior: false,
  active: true,
  ...patch,
});

test('a native system administrator does not receive business access without an active manager or PMO record', async () => {
  const native = await resolveStaffAccess(fakeDb(null, projects, tasks), '6', true);
  assert.equal(native.admin, false);
  assert.equal(native.nativeAdmin, true);
  assert.equal(native.profile, null);
  assert.deepEqual(native.fullProjectIds, []);
  assert.deepEqual(native.taskIds, []);
  for (const adminRole of ['manager', 'pmo'] as const) {
    const portal = await resolveStaffAccess(fakeDb(profile({ adminRole }), projects, tasks), '6', true);
    assert.equal(portal.admin, true);
    assert.equal(portal.nativeAdmin, true);
    assert.equal(portal.profile?.adminRole, adminRole);
  }
});

test('a process senior covers every region of that process but no other process', async () => {
  const access = await resolveStaffAccess(fakeDb(profile({ processSenior: true }), projects, tasks), '6');
  assert.deepEqual([...access.fullProjectIds].sort(), ['1', '2', '4']);
  assert.deepEqual(access.taskIds.sort(), ['12', '13']);
  assert.equal(canManageProject(access, projects[1]), true);
  assert.equal(canManageProject(access, projects[2]), false);
  assert.equal(canManageProject(access, projects[3]), true);
  assert.equal(canAccessTask(access, tasks[0]), false);
  assert.equal(canAccessTask(access, tasks[1]), true);
  assert.equal(canAccessTask(access, tasks[3]), false);
});

test('a region senior is limited to the exact process and region pair', async () => {
  const access = await resolveStaffAccess(fakeDb(profile({ regionSenior: true }), projects, tasks), '6');
  assert.deepEqual(access.fullProjectIds.sort(), ['1', '4']);
  assert.equal(canManageProject(access, projects[1]), false);
  assert.equal(canManageProject(access, projects[2]), false);
  assert.equal(canManageProject(access, projects[3]), true);
  assert.deepEqual(access.taskIds.sort(), ['12', '13']);
});

test('a project PM deputy receives access only to the explicitly assigned project', async () => {
  const assigned = projects.map(project => project.id === '2' ? { ...project, project_deputy_owner_id: '6' } : project);
  const access = await resolveStaffAccess(fakeDb(profile({}), assigned, []), '6');
  assert.deepEqual(access.fullProjectIds, ['2']);
  assert.equal(canManageProject(access, assigned[0]), false);
  const inactive = await resolveStaffAccess(fakeDb(profile({ active: false }), assigned, []), '6');
  assert.deepEqual(inactive.fullProjectIds, []);
});

test('ordinary members keep project-owner and individual task assignment access only', async () => {
  const access = await resolveStaffAccess(fakeDb(profile({}), projects, tasks), '6');
  assert.equal(access.admin, false);
  assert.deepEqual(access.fullProjectIds, []);
  assert.deepEqual(access.taskIds.sort(), ['12', '13']);
  assert.equal(canManageProject(access, projects[3]), false);
  assert.equal(canAccessTask(access, tasks[0]), false);
  assert.equal(canAccessTask(access, tasks[2]), true);
  assert.equal(canAccessTask(access, tasks[3]), false);
});

test('unlinked accounts receive no business scope, even when they are still named as an owner', async () => {
  const access = await resolveStaffAccess(fakeDb(null, projects, tasks), '6');
  assert.equal(access.admin, false);
  assert.equal(access.profile, null);
  assert.deepEqual(access.fullProjectIds, []);
  const owner = await resolveStaffAccess(fakeDb(null, projects, tasks), '9');
  assert.equal(owner.admin, false);
  assert.deepEqual(owner.fullProjectIds, []);
  assert.deepEqual(owner.taskIds, []);
  assert.equal(canManageProject(owner, projects[0]), false);
});

test('an active bound project owner keeps that project in scope', async () => {
  const owner = await resolveStaffAccess(fakeDb(profile({ userId: '9' }), projects, tasks), '9');
  assert.deepEqual([...owner.fullProjectIds].sort(), ['1', '2', '3']);
  assert.deepEqual(owner.taskIds, []);
  assert.equal(canManageProject(owner, projects[0]), true);
  assert.equal(canAccessTask(owner, tasks[3]), true);
  assert.equal(canAccessTask(owner, tasks[0]), true);
});

test('a deactivated roster entry blocks portal project access, including owned projects', async () => {
  const inactive = profile({ userId: '9', active: false, adminRole: 'pmo', processSenior: true });
  const access = await resolveStaffAccess(fakeDb(inactive, projects, tasks), '9');
  assert.equal(access.admin, false);
  assert.equal(access.profile?.active, false);
  assert.deepEqual(access.fullProjectIds, []);
  assert.deepEqual(access.taskIds, []);
  assert.equal(canManageProject(access, projects[0]), false);
  assert.equal(canAccessTask(access, tasks[3]), false);
});

test('missing, malformed and anonymous user IDs never become administrators', async () => {
  for (const uid of [undefined, null, '', '0', 'abc', '1 OR 1=1']) {
    const access = await resolveStaffAccess(fakeDb(null, projects, tasks), uid);
    assert.equal(access.admin, false);
    assert.deepEqual(access.fullProjectIds, []);
    assert.deepEqual(access.taskIds, []);
  }
});

test('only task owners and deputies are task owners; the removed executor field never grants ownership', () => {
  assert.equal(isTaskOwner(tasks[0], '6'), false);
  assert.equal(isTaskOwner(tasks[1], '6'), true);
  assert.equal(isTaskOwner(tasks[2], '6'), true);
  assert.equal(isTaskOwner(tasks[3], '9'), false);
  assert.equal(isTaskOwner(tasks[1], '9'), false);
});
