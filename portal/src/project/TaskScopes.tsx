import { Link, useLocation, useSearchParams } from 'react-router';
import { taskSearch } from './task-search';

export function TaskScopes() {
  const [params] = useSearchParams();
  const path = useLocation().pathname.split('/')[1];
  const scope = path === 'schedule' ? 'tasks' : path;
  return (
    <nav className="pme-switch" aria-label="任务范围">
      {Object.entries({ tasks: '全部任务', mine: '我的任务' }).map(([key, label]) => (
        <Link
          key={key}
          className={scope === key ? 'active' : ''}
          aria-current={scope === key ? 'page' : undefined}
          to={{ pathname: '/' + key, search: taskSearch(params, path, key) }}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
