const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');
const runtimeRoot = process.env.SAMPLE_TEAMS_RUNTIME_ROOT || path.resolve(__dirname, '../../../../../../..');
const runtimeRequire = createRequire(path.join(runtimeRoot, 'package.json'));
const { createMockServer } = runtimeRequire('@nocobase/test');
const { Plugin } = runtimeRequire('@nocobase/server');
const { PluginSampleTeamsServer } = require('../../../dist/server/plugin.js');
const { LEAD_ROLE, MEMBER_ROLE } = require('../../../dist/server/policy.js');
function expect(actual, message) {
  return {
    toBe: (expected) => assert.equal(actual, expected, message),
    toContain: (expected) => assert(actual.includes(expected), message),
  };
}

class TestSchema extends Plugin {
  async load() {
    this.db.collection({
      name: 'spm_team_delegates',
      fields: [
        { name: 'departmentId', type: 'bigInt' },
        { name: 'userId', type: 'bigInt' },
      ],
    });
    this.db.extendCollection({
      name: 'departments',
      fields: [
        { name: 'sampleLeaderId', type: 'bigInt' },
        { name: 'sample_leader', type: 'belongsTo', target: 'users', foreignKey: 'sampleLeaderId' },
        {
          name: 'sample_delegates',
          type: 'belongsToMany',
          target: 'users',
          through: 'spm_team_delegates',
          foreignKey: 'departmentId',
          otherKey: 'userId',
        },
      ],
    });
    this.db.collection({
      name: 'spm_projects',
      createdBy: true,
      fields: [
        { name: 'project_name', type: 'string' },
        { name: 'project_owner_id', type: 'bigInt' },
        { name: 'projectTypeId', type: 'bigInt' },
        { name: 'sampleTeamId', type: 'bigInt' },
        { name: 'sample_team', type: 'belongsTo', target: 'departments', foreignKey: 'sampleTeamId' },
        { name: 'tasks', type: 'hasMany', target: 'spm_project_tasks', foreignKey: 'project_id' },
        { name: 'members', type: 'hasMany', target: 'spm_project_members', foreignKey: 'project_id' },
      ],
    });
    this.db.collection({
      name: 'spm_project_tasks',
      createdBy: true,
      fields: [
        { name: 'task_name', type: 'string' },
        { name: 'task_status', type: 'string' },
        { name: 'project_id', type: 'bigInt' },
        { name: 'owner_id', type: 'bigInt' },
        { name: 'parentId', type: 'bigInt' },
        { name: 'sampleTeamId', type: 'bigInt' },
        { name: 'sample_team', type: 'belongsTo', target: 'departments', foreignKey: 'sampleTeamId' },
        { name: 'project', type: 'belongsTo', target: 'spm_projects', foreignKey: 'project_id' },
      ],
    });
    this.db.collection({
      name: 'spm_project_members',
      fields: [
        { name: 'project_id', type: 'bigInt' },
        { name: 'employee_id', type: 'bigInt' },
        { name: 'leave_date', type: 'dateOnly' },
        { name: 'project_role', type: 'string' },
        { name: 'project', type: 'belongsTo', target: 'spm_projects', foreignKey: 'project_id' },
      ],
    });
    this.db.collection({
      name: 'spm_project_milestones',
      fields: [
        { name: 'project_id', type: 'bigInt' },
        { name: 'milestone_name', type: 'string' },
      ],
    });
    const fs = require('node:fs');
    const modelDir=path.resolve(__dirname,'models');
    const types={input:'string',textarea:'text',number:'double',integer:'integer',checkbox:'boolean',select:'string',json:'json',dateOnly:'dateOnly',datetime:'date',url:'string'};
    for(const name of ['spm_kpis','spm_project_kpis','spm_kpi_updates','spm_project_stages','spm_work_packages','spm_deliverables','spm_deliverable_files','spm_project_risks','spm_change_logs']){
      const spec=JSON.parse(fs.readFileSync(path.join(modelDir,name+'-base.json')));
      this.db.collection({name,template:name==='spm_deliverable_files'?'file':'general',createdBy:true,updatedBy:true,fields:[...spec.fields.map(f=>({name:f.name,type:types[f.interface],defaultValue:f.defaultValue})),...(name==='spm_deliverable_files'?[{name:'title',type:'string'},{name:'filename',type:'string'},{name:'extname',type:'string'},{name:'mimetype',type:'string'},{name:'path',type:'string'},{name:'size',type:'integer'},{name:'storageId',type:'bigInt'},{name:'url',type:'string'},{name:'meta',type:'json',defaultValue:{}}]:[])]});
    }
    for(const name of ['spm_kpis','spm_project_kpis','spm_kpi_updates','spm_project_stages','spm_work_packages','spm_deliverables','spm_deliverable_files','spm_project_risks','spm_change_logs','spm_projects','spm_project_tasks']){
      const spec=JSON.parse(fs.readFileSync(path.join(modelDir,name+'-relations.json')));
      for(const f of spec.fields){
        if(f.target){
          this.db.extendCollection({name,fields:[{name:f.name,type:'belongsTo',target:f.target,foreignKey:f.foreignKey}]});
          if(f.reverseField)this.db.extendCollection({name:f.target,fields:[{name:f.reverseField.name,type:'hasMany',target:name,foreignKey:f.foreignKey}]});
        } else this.db.extendCollection({name,fields:[{name:f.name,type:types[f.interface]}]});
      }
    }
    this.app.acl.allow('*', '*', 'loggedIn');
  }
}

describe('Group leadership with a real NocoBase database and authenticated HTTP', () => {
  let app, admin, leader, delegate, secondDelegate, worker;
  let leaderId, delegateId, secondId, workerId, outsiderId;
  let groupId, otherGroupId, projectId, taskId;
  before(async () => {
    app = await createMockServer({
      database: {
        dialect: 'sqlite',
        storage: ':memory:',
        schema: '',
        tablePrefix: '',
        dialectModule: runtimeRequire(process.env.SAMPLE_TEAMS_SQLITE_MODULE || 'sqlite3'),
      },
      logger: { system: { level: 'error' }, request: { level: 'error' } },
      acl: true,
      registerActions: true,
      plugins: [
        'acl',
        'error-handler',
        'field-sort',
        'users',
        'ui-schema-storage',
        'data-source-main',
        'auth',
        'data-source-manager',
        'collection-tree',
        'file-manager',
        'system-settings',
        'departments',
        'notification-manager',
        'notification-in-app-message',
      ],
      beforeInstall: async (server) => {
        await server.pm.add(TestSchema, { name: 'test-sample-schema', enabled: true });
        await server.pm.add(PluginSampleTeamsServer, {
          name: 'sample-teams',
          packageName: '@nocobase/plugin-sample-teams',
          enabled: true,
        });
      },
    });
    for (const name of [LEAD_ROLE, MEMBER_ROLE])
      await app.db.getRepository('roles').create({ values: { name, title: name } });
    await app.db.getRepository('notificationChannels').create({values:{name:'sample-test',title:'样品项目关键变更',notificationType:'in-app-message',options:{}}});
    const users = [];
    for (const username of ['leader', 'delegate', 'second', 'worker', 'outsider'])
      users.push(await app.db.getRepository('users').create({ values: { username, nickname: username } }));
    [leaderId, delegateId, secondId, workerId, outsiderId] = users.map((user) => user.get('id'));
    admin = await app.agent().login(1, 'root');
    const createGroup = async (title, memberIds, lead, delegateIds) => {
      const response = await admin
        .resource('sampleTeams')
        .save({ values: { title, memberIds, leaderId: lead, delegateIds } });
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body.data.id;
    };
    groupId = await createGroup('Group A', [leaderId, delegateId, secondId, workerId], leaderId, [
      delegateId,
      secondId,
    ]);
    otherGroupId = await createGroup('Group B', [outsiderId], outsiderId, []);
    leader = await app.agent().login(leaderId, LEAD_ROLE);
    delegate = await app.agent().login(delegateId, LEAD_ROLE);
    secondDelegate = await app.agent().login(secondId, LEAD_ROLE);
    worker = await app.agent().login(workerId, MEMBER_ROLE);
  });
  after(async () => {
    if (app) await app.destroy();
  });

  it('lets a leader and multiple delegates create projects and assign a member', async () => {
    const groups = await admin.resource('sampleTeams').list();
    expect(groups.status).toBe(200);
    expect(groups.body.data.items.length).toBe(2);
    const ownGroups = await leader.resource('sampleTeams').list();
    expect(ownGroups.body.data.items.length).toBe(1);
    expect(String(ownGroups.body.data.items[0].id)).toBe(String(groupId));
    for (const agent of [leader, delegate, secondDelegate]) {
      const response = await agent
        .resource('spm_projects')
        .create({ values: { project_name: 'Authorized project', sampleTeamId: groupId } });
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      projectId = response.body.data.id;
    }
    const response = await leader.resource('spm_project_tasks').create({
      values: { task_name: 'Group task', project_id: projectId, sampleTeamId: groupId, owner_id: workerId },
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    taskId = response.body.data.id;
    expect(
      (
        await worker
          .resource('spm_project_tasks')
          .update({ filterByTk: taskId, values: { task_status: 'in_progress' } })
      ).status,
    ).toBe(200);
  });

  it('blocks ordinary creation, cross-group writes, identity spoofing and group self-promotion', async () => {
    expect(
      (await worker.resource('spm_projects').create({ values: { project_name: 'Denied', sampleTeamId: groupId } }))
        .status,
    ).toBe(403);
    expect(
      (await leader.resource('spm_projects').create({ values: { project_name: 'Denied', sampleTeamId: otherGroupId } }))
        .status,
    ).toBe(403);
    expect(
      (
        await delegate
          .resource('spm_projects')
          .update({ filterByTk: projectId, values: { sampleTeamId: otherGroupId } })
      ).status,
    ).toBe(403);
    expect(
      (
        await delegate
          .resource('spm_projects')
          .create({ values: { project_name: 'Denied', sampleTeamId: groupId, createdById: outsiderId } })
      ).status,
    ).toBe(403);
    expect(
      (
        await leader
          .resource('sampleTeams')
          .save({ filterByTk: groupId, values: { title: 'Denied', memberIds: [leaderId], leaderId, delegateIds: [] } })
      ).status,
    ).toBe(403);
    expect((await leader.resource('sampleTeams').get({ filterByTk: otherGroupId })).status).toBe(403);
    expect(
      (await worker.resource('spm_project_tasks').update({ filterByTk: taskId, values: { owner_id: outsiderId } }))
        .status,
    ).toBe(403);
    expect(
      (await leader.resource('spm_project_tasks').update({ filterByTk: taskId, values: { owner_id: outsiderId } }))
        .status,
    ).toBe(400);
    const foreign = await admin
      .resource('spm_projects')
      .create({ values: { project_name: 'Other group', sampleTeamId: otherGroupId } });
    const visible = await leader.resource('spm_projects').list();
    expect(visible.status, JSON.stringify(visible.body)).toBe(200);
    expect(visible.body.data.some((project) => project.id === foreign.body.data.id)).toBe(false);
    expect((await leader.resource('spm_projects.tasks', foreign.body.data.id).add({ values: [taskId] })).status).toBe(
      403,
    );
    expect((await leader.resource('departments.sample_delegates', groupId).add({ values: [outsiderId] })).status).toBe(
      403,
    );
    const aggregate = await leader
      .resource('spm_projects')
      .query({ values: { measures: [{ field: ['id'], aggregation: 'count', alias: 'count' }] } });
    // Native aggregation still requires an explicit field policy, even with a broad logged-in allowance.
    expect(aggregate.status).toBe(403);
  });

  it('revokes a delegate immediately with the existing login and preserves the remaining delegate', async () => {
    const response = await admin.resource('sampleTeams').save({
      filterByTk: groupId,
      values: {
        title: 'Group A',
        memberIds: [leaderId, delegateId, secondId, workerId],
        leaderId,
        delegateIds: [delegateId],
      },
    });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    const revoked = await secondDelegate
      .resource('spm_projects')
      .create({ values: { project_name: 'Revoked', sampleTeamId: groupId } });
    expect([401, 403]).toContain(revoked.status);
    expect(
      (
        await delegate
          .resource('spm_projects')
          .create({ values: { project_name: 'Still authorized', sampleTeamId: groupId } })
      ).status,
    ).toBe(200);
    const invalid = await admin.resource('sampleTeams').save({
      filterByTk: groupId,
      values: { title: 'Must not be saved', memberIds: [workerId], leaderId, delegateIds: [] },
    });
    expect(invalid.status).toBe(400);
    const saved = await admin.resource('sampleTeams').get({ filterByTk: groupId });
    expect(saved.body.data.title).toBe('Group A');
  });

  it('lets every project member manage the project, subtasks, assignments, milestones and membership', async () => {
    const membership = await admin.resource('spm_project_members').create({
      values: { project_id: projectId, employee_id: workerId, project_role: 'Project member' },
    });
    expect(membership.status).toBe(200);
    const change = await worker.resource('spm_projects').update({
      filterByTk: projectId,
      values: { project_name: 'Managed by project member' },
    });
    expect(change.status, JSON.stringify(change.body)).toBe(200);
    const projects = await worker.resource('sampleTeams').projects();
    expect(projects.status, JSON.stringify(projects.body)).toBe(200);
    expect(projects.body.data.some((project) => String(project.id) === String(projectId))).toBe(true);
    const groups = await worker.resource('sampleTeams').managed({ projectId });
    expect(groups.body.data.some((group) => String(group.id) === String(groupId))).toBe(true);
    const subtask = await worker.resource('spm_project_tasks').create({
      values: {
        task_name: 'Project member assigns a subtask',
        project_id: projectId,
        sampleTeamId: groupId,
        parentId: taskId,
        owner_id: delegateId,
      },
    });
    expect(subtask.status, JSON.stringify(subtask.body)).toBe(200);
    expect(
      (
        await worker.resource('spm_project_tasks').update({
          filterByTk: subtask.body.data.id,
          values: { owner_id: leaderId },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await worker.resource('spm_project_milestones').create({
          values: { project_id: projectId, milestone_name: 'Project member milestone' },
        })
      ).status,
    ).toBe(200);
    const added = await worker.resource('spm_project_members').create({
      values: { project_id: projectId, employee_id: secondId, project_role: 'New collaborator' },
    });
    expect(added.status).toBe(200);
    const secondMember = await app.agent().login(secondId, MEMBER_ROLE);
    expect(
      (
        await secondMember.resource('spm_projects').update({
          filterByTk: projectId,
          values: { project_name: 'Managed by added collaborator' },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await worker.resource('spm_projects').create({
          values: { project_name: 'Only leaders may create', sampleTeamId: groupId },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await worker.resource('spm_project_tasks').create({
          values: {
            task_name: 'Cross-group denied',
            project_id: projectId,
            sampleTeamId: groupId,
            owner_id: outsiderId,
          },
        })
      ).status,
    ).toBe(400);
    const unrelated = await admin.resource('spm_projects').create({
      values: { project_name: 'Other project in same group', sampleTeamId: groupId },
    });
    expect(
      (
        await worker.resource('spm_projects').update({
          filterByTk: unrelated.body.data.id,
          values: { project_name: 'Not a member' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await worker.resource('spm_project_tasks').create({
          values: { task_name: 'Not a member', project_id: unrelated.body.data.id, sampleTeamId: groupId },
        })
      ).status,
    ).toBe(403);
    const removed = await worker.resource('spm_project_members').update({
      filterByTk: added.body.data.id,
      values: { leave_date: '2026-12-08' },
    });
    expect(removed.status).toBe(200);
    expect(
      (
        await secondMember.resource('spm_projects').update({
          filterByTk: projectId,
          values: { project_name: 'Removed member denied with original session' },
        })
      ).status,
    ).toBe(403);
  });
  it('keeps KPI contributions independent and enforces structure, reporting and review boundaries',async()=>{
    const create=async(agent,resource,values)=>{const r=await agent.resource(resource).create({values});assert.equal(r.status,200,JSON.stringify(r.body));return r.body.data};
    const project=await create(leader,'spm_projects',{project_name:'System test',sampleTeamId:groupId});
    await create(admin,'spm_project_members',{project_id:project.id,employee_id:workerId,project_role:'Collaborator'});
    const stage=await create(worker,'spm_project_stages',{project_id:project.id,title:'Stage',progress:10});
    const pack=await create(worker,'spm_work_packages',{project_id:project.id,stageId:stage.id,title:'Work package',status:'planned'});
    const delivery=await create(worker,'spm_deliverables',{project_id:project.id,workPackageId:pack.id,title:'Deliverable',status:'draft'});
    const upload=await worker.post('/spm_deliverable_files:create?deliverableId='+delivery.id).attach('file',Buffer.from('SAMPLE_DELIVERY_TEST\n'),'proof.txt');assert.equal(upload.status,200,JSON.stringify(upload.body));
    const file=upload.body.data;assert.equal(String(file.deliverableId),String(delivery.id));
    const outside=await app.agent().login(outsiderId,LEAD_ROLE);
    assert.equal((await outside.get(file.url)).status,403);
    const download=await worker.get(file.url);assert.equal(download.status,302,JSON.stringify(download.body));
    const kpis=[];
    for(let i=0;i<2;i++)kpis.push(await create(admin,'spm_kpis',{title:'KPI '+i,year:2026,departmentLevel:2,departmentId:groupId,ownerId:leaderId}));
    const links=[];
    for(let i=0;i<2;i++)links.push(await create(leader,'spm_project_kpis',{project_id:project.id,kpiId:kpis[i].id,achievement:i?75:20}));
    const update=await leader.resource('spm_project_kpis').update({filterByTk:links[0].id,values:{achievement:40}});assert.equal(update.status,200,JSON.stringify(update.body));
    const other=await admin.resource('spm_project_kpis').get({filterByTk:links[1].id});assert.equal(Number(other.body.data.achievement),75);
    assert.equal((await worker.resource('spm_kpis').update({filterByTk:kpis[0].id,values:{target_value:'Forbidden'}})).status,403);
    assert.equal((await worker.resource('spm_project_kpis').update({filterByTk:links[0].id,values:{achievement:90}})).status,403);
    const risk=await create(worker,'spm_project_risks',{project_id:project.id,stageId:stage.id,workPackageId:pack.id,deliverableId:delivery.id,title:'Risk',strategy:'Respond',status:'open'});
    assert.equal((await worker.resource('spm_project_risks').update({filterByTk:risk.id,values:{review_status:'seen'}})).status,403);
    assert.equal((await leader.resource('spm_project_risks').update({filterByTk:risk.id,values:{review_status:'seen',review_note:'Reviewed'}})).status,200);
    let r=await admin.resource('spm_project_risks').get({filterByTk:risk.id});assert.equal(r.body.data.review_status,'seen');assert.equal(String(r.body.data.reviewerId),String(leaderId));
    assert.equal((await worker.resource('spm_project_risks').update({filterByTk:risk.id,values:{strategy:'Updated'}})).status,200);
    r=await admin.resource('spm_project_risks').get({filterByTk:risk.id});assert.equal(r.body.data.review_status,'pending');
    const unrelated=await create(leader,'spm_projects',{project_name:'Other project',sampleTeamId:groupId});
    assert.equal((await worker.resource('spm_work_packages').create({values:{project_id:unrelated.id,stageId:stage.id,title:'Forbidden'}})).status,403);
    assert.equal((await leader.resource('spm_work_packages').create({values:{project_id:unrelated.id,stageId:stage.id,title:'Mismatch'}})).status,400);
    const task=await create(worker,'spm_project_tasks',{project_id:project.id,sampleTeamId:groupId,task_name:'Parent',workPackageId:pack.id});
    const child=await create(worker,'spm_project_tasks',{project_id:project.id,sampleTeamId:groupId,task_name:'Child',parentId:task.id});assert.equal(String(child.workPackageId),String(pack.id));
    assert.equal((await admin.resource('spm_project_tasks').create({values:{project_id:unrelated.id,sampleTeamId:groupId,task_name:'Cross project parent',parentId:task.id}})).status,400);
    const moved=await create(worker,'spm_work_packages',{project_id:project.id,stageId:stage.id,title:'Moved package'});assert.equal((await worker.resource('spm_project_tasks').update({filterByTk:task.id,values:{workPackageId:moved.id}})).status,200);const movedChild=await admin.resource('spm_project_tasks').get({filterByTk:child.id});assert.equal(String(movedChild.body.data.workPackageId),String(moved.id));
    const a=await create(worker,'spm_project_tasks',{project_id:project.id,sampleTeamId:groupId,task_name:'FS A'});
    const b=await create(worker,'spm_project_tasks',{project_id:project.id,sampleTeamId:groupId,task_name:'FS B',predecessorId:a.id});
    assert.equal((await worker.resource('spm_project_tasks').update({filterByTk:a.id,values:{predecessorId:b.id}})).status,400);
    assert.equal((await worker.resource('spm_project_tasks').update({filterByTk:task.id,values:{task_progress:101}})).status,400);
    const logs=await admin.resource('spm_change_logs').list({filter:{project_id:project.id}});assert.equal(logs.status,200);assert(logs.body.data.length>0);
    const notifications=await leader.resource('myInAppMessages').list();assert.equal(notifications.status,200);assert(notifications.body.data.messages.length>0,JSON.stringify(notifications.body));
    const sent=await app.db.getRepository('spm_change_logs').count({filter:{project_id:project.id,notification_status:'sent'}});assert(sent>0);
    assert.equal((await worker.resource('spm_change_logs').update({filterByTk:logs.body.data[0].id,values:{action:'Fake'}})).status,403);
  });

});
