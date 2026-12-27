import { useMemo } from 'react';
import {
  AIEmployeeShortcut,
  useAIPageElementHandle,
  useAI,
  type AIEmployeeTask,
} from '@/extensions/nocobase-ai';
import { type Project } from './domain';
export function ProjectAI({ project }: { project: Project }) {
  const ai = useAI();
  const employee =
    ai.employees.find((e) => e.username === 'ellis') ||
    ai.employees.find((e) => !['nathan', 'dara', 'lina', 'orin'].includes(e.username.toLowerCase()));
  const context = useAIPageElementHandle({
    id: 'sample-project-' + project.id,
    title: project.project_name,
    kind: 'record-detail',
    getContext: () => ({ resource: 'spm_projects', record: project }),
  });
  const tasks = useMemo<AIEmployeeTask[]>(
    () => [
      {
        title: '分析交付风险',
        autoSend: false,
        message: {
          user: '请用中文分析当前样品项目的交付风险。根据项目说明、当前卡点、进度、预计验收日和验收标准，列出待确认项与可执行的下一步。项目完成以实际验收通过为准。未提供的数据请明确列为待确认，不要编造。只提供建议。',
          workContext: [context.context],
        },
      },
      {
        title: '拟定验收检查清单',
        autoSend: false,
        message: {
          user: '根据当前样品项目的验收标准，起草供执行人核对的验收检查清单。区分尺寸或试装核查、验收确认和记录留存。缺失的图纸参数请写成待填写项。使用中文，只输出草稿。',
          workContext: [context.context],
        },
      },
    ],
    [context.context]
  );
  if (ai.configurationStatus !== 'ready' || !ai.hasEnabledModels || !employee)
    return <span className="ai-unavailable">AI 辅助待管理员配置模型后启用</span>;
  return (
    <div ref={context.ref}>
      <AIEmployeeShortcut aiEmployee={employee.username} tasks={tasks} label="项目 AI 助手" size={27} />
    </div>
  );
}
