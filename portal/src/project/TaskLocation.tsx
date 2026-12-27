import { AclField } from '@/extensions/nocobase-acl';
import { R, taskLocationLabel, type Task } from './domain';

export function TaskLocation({ task, action }: { task: Task; action: 'list' | 'get' }) {
  return (
    <AclField resource={R.tasks} action={action} field="process_code">
      <AclField resource={R.tasks} action={action} field="region_code">
        <span className="task-location" aria-label="任务制程与区域">
          {taskLocationLabel(task)}
        </span>
      </AclField>
    </AclField>
  );
}
