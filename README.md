# PME 设备项目管理

基于 NocoBase 2.x 的设备项目协作应用，包含项目、任务、里程碑、派发审批、干系人、人员权限和工作看板等功能。

## 功能

- 待办中心与项目、任务、里程碑管理
- 项目承接和任务派发、任务变更及完成审批、里程碑修改审批
- 人员角色、制程及区域权限，按后端授权范围访问数据
- 干系人及项目成员管理
- 高级筛选、排序、分组和自定义显示字段，配置随账号同步
- 工作概况看板，支持时间周期、人员统计、圆环图及下钻明细

## 源码结构

| 目录 | 内容 |
| --- | --- |
| portal/ | React、TypeScript、Vite 门户和组件、功能测试 |
| plugins/plugin-sample-teams/ | 项目、任务、人员、派发、审批及干系人等服务端逻辑 |
| plugins/plugin-department-workspace/ | 部门工作区及访问范围插件 |

## 完整部署与更新

已有 NocoBase 2.4.0-alpha.20 + MySQL 8.0 底座的用户可下载[完整迁移包](migration/README.md)。包内包含源码、编译资源、公开演示数据及部署说明，支持已有账号密码保留。

## 开发环境

当前代码基于 NocoBase 2.4.0-alpha.24 和 Portal SDK 2.1.x 开发。需要一个已经配置相应项目、任务、里程碑等业务集合和角色 ACL 的 NocoBase 2.x 实例。插件源码中的迁移和测试模型提供部分业务模型参考。完整业务数据库及实例 ACL 配置需自行建立。

1. 在对应版本的 NocoBase 源码项目中安装这两个自定义插件。将插件目录放到 packages/plugins/@nocobase/，使用该项目所支持的插件编译、安装、启用流程。
2. 在 portal/ 目录安装依赖并根据自己的测试实例填写 API 地址。
3. 在 NocoBase 门户管理中使用对应的门户路径部署构建产物。

    cd portal
    pnpm install --frozen-lockfile
    cp .env.example .env.local
    pnpm dev

本地检查及生产构建。

    pnpm typecheck
    pnpm test
    pnpm build:portal

构建部署时使用自己的门户路径和 API 地址；生产环境通过用户会话进行登录和授权。测试账号由环境变量提供，建议在隔离测试实例运行端到端测试。

## 许可

应用原创部分采用 [Apache-2.0](LICENSE)。有关 NocoBase 上游材料及依赖的许可说明见 [NOTICE.md](NOTICE.md)。
