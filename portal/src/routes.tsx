import { defineAppRoutes } from "@nocobase/portal-sdk/routing";
import type { AppRouteDefinition } from "@nocobase/portal-sdk/routing";
import {
  LayoutDashboard,
  Layers,
  ListTodo,
  CircleUserRound,
  SlidersHorizontal,
  CalendarDays,
  Target,
  Bell,
  Settings2,
  ScrollText,
  ClipboardCheck,
  UserRoundCog,
  FileCheck2,
  Send,
} from "lucide-react";
const editor = () => import("./project/Editor");
const dispatch = () => import("./project/Dispatch");
const logsPage = () => import("./project/Logs");
const taskDetail = () => import("./project/TaskDetail");
const taskChildren = (
  prefix: string,
  canonical = false
): AppRouteDefinition[] => [
  ...(canonical
    ? [
        {
          name: prefix + ".create",
          path: "create",
          resourceAction: "create" as const,
          lazy: dispatch,
        },
        {
          name: prefix + ".edit",
          path: "edit/:taskId",
          resourceAction: "edit" as const,
          lazy: editor,
        },
        {
          name: prefix + ".show",
          path: "show/:taskId",
          resourceAction: "show" as const,
          lazy: taskDetail,
          children: [
            { name: prefix + ".show.edit", path: "edit", lazy: editor },
            {
              name: prefix + ".show.milestone.create",
              path: "milestone/create",
              lazy: editor,
            },
            {
              name: prefix + ".show.milestone.edit",
              path: "milestone/:milestoneId",
              lazy: editor,
            },
          ],
        },
      ]
    : [
        { name: prefix + ".create", path: "create", lazy: dispatch },
        { name: prefix + ".edit", path: "edit/:taskId", lazy: editor },
        {
          name: prefix + ".show",
          path: "show/:taskId",
          lazy: taskDetail,
          children: [
            { name: prefix + ".show.edit", path: "edit", lazy: editor },
            {
              name: prefix + ".show.milestone.create",
              path: "milestone/create",
              lazy: editor,
            },
            {
              name: prefix + ".show.milestone.edit",
              path: "milestone/:milestoneId",
              lazy: editor,
            },
          ],
        },
      ]),
];
export const registryRoutesEnabled = false;
const systemEditor = () => import("./project/system/SystemEditor");
export const appRoutes = defineAppRoutes([
  {
    name: "spm_kpis",
    path: "/kpis",
    outlet: "manual",
    lazy: () => import("./project/system/Kpis"),
    resource: {
      meta: {
        label: "KPI台账",
        icon: <Target />,
        priority: 10,
        acl: { type: "collection", resource: "spm_kpis" },
      },
    },
    children: [
      {
        name: "kpis.create",
        path: "create",
        resourceAction: "create",
        lazy: systemEditor,
      },
      {
        name: "kpis.show",
        path: ":kpiId",
        resourceAction: "show",
        outlet: "manual",
        lazy: () =>
          import("./project/system/Kpis").then((m) => ({
            default: m.KpiDetail,
          })),
        children: [
          {
            name: "kpis.edit",
            path: "edit",
            resourceAction: "edit",
            lazy: systemEditor,
          },
          { name: "kpis.report", path: "report", lazy: systemEditor },
        ],
      },
    ],
  },
  {
    name: "notifications",
    path: "/notifications",
    lazy: () => import("./project/system/Notifications"),
    resource: {
      meta: {
        label: "站内通知",
        icon: <Bell />,
        priority: 3,
        acl: { type: "authenticated" },
      },
    },
  },
  {
    name: "projectTypeSettings",
    path: "/settings/project-types",
    lazy: () => import("./project/ProjectTypes"),
    resource: {
      meta: {
        label: "项目类型设置",
        icon: <Settings2 />,
        priority: 13,
        acl: { type: "collection", resource: "spm_project_types" },
      },
    },
  },
  {
    name: "operationLogs",
    path: "/logs",
    lazy: logsPage,
    resource: {
      meta: {
        label: "操作日志",
        icon: <ScrollText />,
        priority: 15,
        acl: { type: "collection", resource: "spm_change_logs" },
      },
    },
  },
  {
    name: "workbench",
    path: "/workbench",
    lazy: () => import("./project/Workbench"),
    resource: {
      meta: {
        label: "待办中心",
        icon: <ClipboardCheck />,
        priority: 0, acl: { type: "authenticated" },
      },
    },
  },
  {
    name: "overview",
    path: "/overview",
    lazy: () => import("./project/Overview"),
    resource: {
      meta: {
        label: "工作概览",
        icon: <LayoutDashboard />,
        priority: 1,
        acl: { type: "collection", resource: "spm_projects" },
      },
    },
  },
  {
    name: "spm_projects",
    path: "/projects",
    outlet: "manual",
    lazy: () => import("./project/Projects"),
    resource: {
      meta: {
        label: "项目",
        icon: <Layers />,
        priority: 5,
        acl: { type: "collection" },
      },
    },
    children: [
      {
        name: "projects.create",
        path: "create",
        resourceAction: "create",
        lazy: dispatch,
      },
      {
        name: "projects.show",
        path: ":projectId",
        resourceAction: "show",
        outlet: "manual",
        lazy: () => import("./project/ProjectDetail"),
        children: [
          { name: "projects.show.edit", path: "edit", lazy: editor },
          {
            name: "projects.system.create",
            path: "system/:systemKind/create",
            lazy: systemEditor,
          },
          {
            name: "projects.system.edit",
            path: "system/:systemKind/:entityId",
            lazy: systemEditor,
          },
          {
            name: "projects.show.acceptance",
            path: "acceptance",
            lazy: editor,
          },
          { name: "projects.task.create", path: "task/create", lazy: dispatch },
          {
            name: "projects.task.edit",
            path: "task/edit/:taskId",
            lazy: editor,
          },
          {
            name: "projects.task.show",
            path: "task/show/:taskId",
            lazy: taskDetail,
            children: [
              { name: "projects.task.show.edit", path: "edit", lazy: editor },
              {
                name: "projects.task.show.milestone.create",
                path: "milestone/create",
                lazy: editor,
              },
              {
                name: "projects.task.show.milestone.edit",
                path: "milestone/:milestoneId",
                lazy: editor,
              },
            ],
          },
          { name: "projects.member.new", path: "member/create", lazy: editor },
        ],
      },
    ],
  },
  {
    name: "spm_project_tasks",
    path: "/tasks",
    outlet: "manual",
    lazy: () => import("./project/Tasks"),
    resource: {
      meta: {
        label: "任务中心",
        icon: <ListTodo />,
        priority: 6,
        acl: { type: "collection" },
      },
    },
    children: taskChildren("tasks", true),
  },
  {
    name: "workflow_center",
    path: "/workflows",
    lazy: () => import("./project/WorkflowCenter"),
    resource: {
      meta: {
        label: "流程中心",
        icon: <FileCheck2 />,
        priority: 7,
        acl: { type: "collection" },
      },
    },
  },
  {
    name: "dispatch",
    path: "/dispatch",
    lazy: dispatch,
    resource: {
      meta: {
        label: "派发管理",
        icon: <Send />,
        priority: 7,
        acl: { type: "authenticated" },
      },
    },
  },
  {
    name: "schedule",
    path: "/schedule",
    outlet: "manual",
    lazy: () => import("./project/Tasks"),
    resource: {
      meta: {
        label: "项目排期",
        icon: <CalendarDays />,
        priority: 7,
        acl: { type: "collection", resource: "spm_project_tasks" },
      },
    },
    children: taskChildren("schedule"),
  },
  {
    name: "staffPermissions",
    path: "/staff-permissions",
    lazy: () => import("./project/StaffPermissions"),
    resource: {
      meta: {
        label: "人员权限",
        icon: <UserRoundCog />,
        priority: 8,
        acl: { type: "authenticated" },
      },
    },
  },
  {
    name: "mine",
    path: "/mine",
    outlet: "manual",
    lazy: () => import("./project/Tasks"),
    resource: {
      meta: {
        label: "我的任务",
        icon: <CircleUserRound />,
        priority: 9,
        acl: { type: "collection", resource: "spm_project_tasks" },
      },
    },
    children: taskChildren("mine"),
  },
  {
    name: "preferences",
    path: "/preferences",
    lazy: () => import("./project/Preferences"),
    resource: {
      meta: { label: "工作区设置", icon: <SlidersHorizontal />, priority: 14 },
    },
  },
]);

