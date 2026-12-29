import { randomUUID } from 'node:crypto';
import { DataTypes, type Database } from '@nocobase/database';
import type { Context } from '@nocobase/actions';
import { QueryTypes } from 'sequelize';
import { idOf, valuesOf, assertColumns, TeamError } from './policy';
import type { StaffAccess } from './owner-access';

const table = 'spm_project_stakeholder_details';
const string = (value: unknown) => String(value ?? '');
const editable = ['name','employeeNo','department','process','region','category','role','duty','expectation','remark'] as const;
type Details = Record<typeof editable[number], string>;
type Link = { id: string; name: string };
type Row = Details & { id: string; roles: string[]; tasks: Link[]; milestones: Link[]; automatic: boolean; manual: boolean };
type SqlRow = Record<string, any>;

export class StakeholdersService {
  constructor(private db: Database, private scope: (ctx: Context) => StaffAccess) {}
  async load() {
    const qi = this.db.sequelize.getQueryInterface();
    if (await qi.tableExists(table)) {
      const keys = await qi.getForeignKeyReferencesForTable(table) as Array<{ columnName: string; referencedTableName: string }>;
      if (!keys.some(key => key.columnName === 'project_id' && key.referencedTableName === 'spm_projects')) {
        await qi.addConstraint(table, { fields: ['project_id'], type: 'foreign key', name: 'spm_stakeholder_project_fk', references: { table: 'spm_projects', field: 'id' }, onDelete: 'CASCADE', onUpdate: 'CASCADE' });
      }
      return;
    }
    await qi.createTable(table, {
      project_id: { type: DataTypes.BIGINT, primaryKey: true, references: { model: 'spm_projects', key: 'id' }, onDelete: 'CASCADE' },
      person_key: { type: DataTypes.STRING(64), primaryKey: true },
      manual: { type: DataTypes.BOOLEAN, allowNull: false },
      details: { type: DataTypes.JSON, allowNull: false },
    });
  }
  private select(sql: string, replacements: Record<string, unknown>) {
    return this.db.sequelize.query<SqlRow>(sql, { replacements, type: QueryTypes.SELECT });
  }
  private async rows(project: SqlRow): Promise<Row[]> {
    const id = string(project.id);
    const [members, tasks, milestones, saved] = await Promise.all([
      this.select('SELECT employee_id, project_role FROM spm_project_members WHERE project_id=:id AND (leave_date IS NULL OR leave_date>CURRENT_DATE)', { id }),
      this.select('SELECT id, task_name, task_owner_id, deputy_owner_id FROM spm_project_tasks WHERE project_id=:id', { id }),
      this.select('SELECT id, milestone_name, owner_id FROM spm_project_milestones WHERE project_id=:id', { id }),
      this.select('SELECT person_key, manual, details FROM '+table+' WHERE project_id=:id', { id }),
    ]);
    const map = new Map<string, Row>();
    function add(uid: unknown, role: string, link?: Link, kind?: 'tasks'|'milestones') {
      if (!/^[1-9]\d*$/.test(string(uid))) return;
      const key = 'u:'+uid;
      let row = map.get(key);
      if (!row) {
        row = { id:key, name:'', employeeNo:'', department:'', process:'', region:'', category:'内部人员', role:'', duty:'', expectation:'', remark:'', roles:[], tasks:[], milestones:[], automatic:true, manual:false };
        map.set(key,row);
      }
      if (!row.roles.includes(role)) row.roles.push(role);
      if (link && kind && !row[kind].some(x=>x.id===link.id)) row[kind].push(link);
    }
    add(project.project_owner_id,'项目PM');
    add(project.project_deputy_owner_id,'项目PM_副手');
    for (const m of members) { add(m.employee_id,'项目成员'); if (m.project_role) add(m.employee_id,string(m.project_role)); }
    for (const t of tasks) {
      const link = { id:string(t.id), name:string(t.task_name) };
      add(t.task_owner_id,'任务负责人',link,'tasks'); add(t.deputy_owner_id,'任务负责人副手',link,'tasks');
    }
    for (const m of milestones) add(m.owner_id,'里程碑负责人',{id:string(m.id),name:string(m.milestone_name)},'milestones');
    for (const s of saved) {
      const key = string(s.person_key);
      const prior = map.get(key);
      if (!prior && !Number(s.manual)) continue;
      const details = typeof s.details==='string' ? JSON.parse(s.details) : s.details;
      const row = { id:key, roles:[], tasks:[], milestones:[], automatic:false, ...prior, ...details, manual:Boolean(Number(s.manual)) } as Row;
      map.set(key,row);
    }
    const ids = [...map.keys()].filter(key=>key.startsWith('u:')).map(key=>key.slice(2));
    if (ids.length) {
      const people = await this.select('SELECT u.id, u.nickname, u.username, s.name, s.employee_no, s.process_code, s.region_code, u.main_department_id, d.title AS department FROM users u LEFT JOIN spm_staff_permissions s ON s.user_id=u.id LEFT JOIN departments d ON d.id=u.main_department_id WHERE u.id IN (:ids)',{ids});
      for (const p of people) {
        const row = map.get('u:'+p.id)!;
        row.name = string(p.name || p.nickname || p.username || row.name);
        row.employeeNo = string(p.employee_no || row.employeeNo);
        row.process = string(p.process_code || row.process);
        row.region = string(p.region_code || row.region);
        row.department = row.department || string(p.department);
        const differentDepartment = p.main_department_id && project.owner_department_id ? string(p.main_department_id)!==string(project.owner_department_id) : row.process && row.process!==project.process_code;
        row.category = differentDepartment ? '跨部门人员' : '内部人员';
      }
    }
    for (const row of map.values()) {
      if (row.role && !row.roles.includes(row.role)) row.roles.push(row.role);
      if (!row.name) row.name = row.id.startsWith('u:') ? '人员 #'+row.id.slice(2) : '未命名';
    }
    return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  }
  async handle(ctx: Context, action: 'access'|'list'|'save'|'remove') {
    try {
      if (!ctx.state.currentUser) throw new TeamError('Sign in to continue',401);
      const access = this.scope(ctx);
      const input = valuesOf(ctx.action.params.values);
      const id = idOf(input.projectId);
      if (!access.profile?.active || (!access.admin && !access.fullProjectIds.includes(id))) throw new TeamError('Project access denied',403);
      const project = (await this.select('SELECT p.id, p.project_owner_id, p.project_deputy_owner_id, p.process_code, p.archived, u.main_department_id AS owner_department_id FROM spm_projects p LEFT JOIN users u ON u.id=p.project_owner_id WHERE p.id=:id',{id}))[0];
      if (!project) throw new TeamError('Project not found',404);
      if (action === 'access') {
        ctx.withoutDataWrapping = true;
        ctx.body = { canEdit: !Number(project.archived) };
        return;
      }
      if (action !== 'list') {
        if (Number(project.archived)) throw new TeamError('Archived project is read only',403);
        const rows = await this.rows(project);
        let key = string(input.id);
        const existing = rows.find(row=>row.id===key);
        if (key && !existing) throw new TeamError('Stakeholder not found',404);
        if (action==='remove') {
          if (!existing?.manual || existing.automatic) throw new TeamError('Only manual stakeholders can be removed',400);
          await this.db.sequelize.query('DELETE FROM '+table+' WHERE project_id=:id AND person_key=:key',{replacements:{id,key}});
        } else {
          const raw = valuesOf(input.details);
          assertColumns(raw,editable);
          const details = Object.fromEntries(editable.map(field=>[field,string(raw[field]).trim()])) as Details;
          if (editable.some(field=>details[field].length>(['duty','expectation','remark'].includes(field)?4000:200))) throw new TeamError('Field is too long');
          if (!['内部人员','跨部门人员','外部人员'].includes(details.category)) throw new TeamError('Invalid stakeholder category');
          if (!key) {
            if (details.category!=='外部人员' && details.employeeNo) {
              const staff = await this.select('SELECT user_id FROM spm_staff_permissions WHERE employee_no=:no AND active=1 AND user_id IS NOT NULL',{no:details.employeeNo});
              if (staff.length) key='u:'+staff[0].user_id;
            }
            if (!key) { if (!details.name) throw new TeamError('Name is required'); key='m:'+randomUUID(); }
            if (rows.some(row=>row.id===key || (details.employeeNo && row.employeeNo===details.employeeNo && details.category!=='外部人员' && row.category!=='外部人员'))) throw new TeamError('Stakeholder already exists');
          }
          const manual = !existing || existing.manual || Boolean(details.department || details.role || details.duty || details.expectation || details.remark);
          await this.db.sequelize.query('INSERT INTO '+table+' (project_id,person_key,manual,details) VALUES (:id,:key,:manual,:details) ON DUPLICATE KEY UPDATE details=VALUES(details), manual=VALUES(manual)',{replacements:{id,key,manual:manual?1:0,details:JSON.stringify(details)}});
        }
      }
      ctx.withoutDataWrapping = true;
      ctx.body = { rows:await this.rows(project), canEdit:!Number(project.archived) };
    } catch(error) { if(error instanceof TeamError) ctx.throw(error.status,error.code); throw error; }
  }
}
