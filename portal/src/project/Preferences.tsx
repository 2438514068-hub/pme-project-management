import { useState } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { useAI } from '@/extensions/nocobase-ai';
import { toast } from 'sonner';
import { PageTitle, Section, Field } from './ui';
import { nameOf, type Person } from './domain';
import { SearchSelect } from './SearchSelect';
export default function Preferences() {
  const { data: user } = useGetIdentity<Person>(),
    ai = useAI();
  const key = 'sample-project-preferences:' + user?.id;
  const read = () => {
    try {
      return JSON.parse(localStorage.getItem(key) || '{}');
    } catch {
      return {};
    }
  };
  const [values, setValues] = useState<Record<string, string>>(read);
  function save(name: string, value: string) {
    const next = { ...values, [name]: value };
    setValues(next);
    localStorage.setItem(key, JSON.stringify(next));
    if (name === 'density') document.documentElement.dataset.projectDensity = value;
    toast.success('显示偏好已保存');
  }
  return (
    <>
      <PageTitle title="工作区设置" subtitle="按自己的工作习惯调整项目空间。" />
      <div className="preferences-grid">
        <Section title="显示偏好">
          <div className="preferences-fields">
            <Field label="任务默认视图">
              <SearchSelect
                aria-label="任务默认视图"
                value={values.taskView || 'list'}
                onChange={(e) => save('taskView', e.target.value)}
              >
                <option value="list">列表</option>
                <option value="board">看板</option>
                <option value="calendar">日历</option>
                <option value="timeline">时间轴</option>
              </SearchSelect>
            </Field>
            <Field label="列表密度">
              <SearchSelect
                aria-label="列表密度"
                value={values.density || 'normal'}
                onChange={(e) => save('density', e.target.value)}
              >
                <option value="normal">舒适</option>
                <option value="compact">紧凑</option>
              </SearchSelect>
            </Field>
            <p>显示偏好保存在当前浏览器，适用于你的账号。</p>
          </div>
        </Section>
        <Section title="当前工作区">
          <dl className="workspace-info">
            <div>
              <dt>当前用户</dt>
              <dd>{nameOf(user)}</dd>
            </div>
            <div>
              <dt>空间</dt>
              <dd>PME · 设备项目管理</dd>
            </div>
            <div>
              <dt>项目完成条件</dt>
              <dd>实际验收通过</dd>
            </div>
            <div>
              <dt>AI 辅助状态</dt>
              <dd>
                {ai.hasEnabledModels
                  ? '已发现可用模型，可在项目详情中使用助手'
                  : '等待管理员在 NocoBase 配置模型'}
              </dd>
            </div>
          </dl>
        </Section>
      </div>
      <Section title="项目协作流程">
        <div className="workflow-guide">
          {[
            ['创建项目', '写清项目价值、交付目标、验收标准和计划日期。'],
            ['分配负责人', '由项目负责人拆分任务、指定任务负责人和副手，并跟踪排期。'],
            ['执行与协作', '任务负责人和副手更新任务进度、卡点与交付结果，在讨论中保留协作记录。'],
            ['反馈执行', '更新任务状态、卡点与交付结果，在讨论中保留协作记录。'],
            ['验收', '确认通过后登记实际验收日期与反馈，完成项目交付。'],
          ].map(([title, text]) => (
            <article key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </Section>
    </>
  );
}
