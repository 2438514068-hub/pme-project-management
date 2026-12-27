# 样品小组与代理人管理

适用于 NocoBase 2.4.0-alpha.20，配合 `sample-project-ai` AI 门户。

管理员可创建/编辑小组、维护现有系统用户成员、指定一名组长与多名代理人。组长与代理人拥有相同的本组项目创建和派工权限。0.2.0起，本组内的项目负责人、有效项目成员均可管理整个已加入项目：编辑项目、创建主/子任务、组内派工、维护里程碑和项目成员。新建项目仍仅允许组长、代理人与管理员。未加入项目的普通成员保留本组查看和自己任务的进度更新权限。移出项目（填写leave_date）、移出小组或撤销代理后，后续请求即时重新核验权限。

本插件复用原生 `departments.members`，新增的小组长/代理字段与原生部门 owners 分开保存。项目通过 `sampleTeamId` 关联所属小组。安装前须通过官方数据建模 CLI 应用配套 `departments.json` 与 `spm_projects.json`，并按配套权限矩阵配置三个专用角色及 `sample-project-ai` 的门户入口授权。不要修改全局角色模式或新用户默认角色来代替本组授权。

角色：`r_sample_project_admin`、`r_sample_project_lead`、`r_sample_project_member`。组长/代理人和成员角色通过原生 `attachRoles` 机制实时附加，不持久化复制个人权限，不授予系统配置、插件安装或批量导出权限。`root` 保留管理员权限。

管理员权限片段为 `pm.sample-teams`；只读入口片段为 `ui.sample-teams.read`。服务端同时限制伪造分组、跨组写入、嵌套关联、批量更新和冒用其他创建者。统计查询仍使用 NocoBase 原生字段与数据权限校验。

接口使用 NocoBase 标准资源格式：`sampleTeams:list/get/managed/projects/save/manage`。`projects` 只返回当前用户可管理项目的id、project_name和sampleTeamId；`managed` 可传projectId，返回该项目可派工的小组。`save` 请求包含 `title`、`memberIds`、`leaderId` 和 `delegateIds`，更新时附 `filterByTk`。组长和代理人必须在成员列表内，组长不能重复设为代理人。保存成员和代理关系使用同一数据库事务。

普通成员的项目/任务/里程碑/项目成员权限须同时应用配套“样品项目成员协作”ACL范围。任务更新范围保留自己的任务，但服务端仅允许未加入项目的任务执行人更新状态、说明和卡点。项目成员可邀请本组同事加入项目；原有项目负责人在负责人字段变更前仍拥有该项目权限。跨组转移项目与任务仍仅管理员可操作。

在管理员插件管理页面上传配套 tgz 后，通过本工程官方 CLI 启用插件。NAS 实际安装和启用状态以同包验收结果为准。停用插件不会删除成员或项目数据；运行此门户时应保留服务端校验插件。

服务端测试使用真实 NocoBase 应用、SQLite 数据库和已认证 HTTP 请求，覆盖多个代理人、越权与撤权。测试只在独立数据库中运行，不连接公司接口。
