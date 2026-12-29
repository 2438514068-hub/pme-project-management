import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Building2, LoaderCircle, ShieldCheck } from 'lucide-react';
import { Button } from './ui';
import { type Person, messageOf } from './domain';
import {
  directoryCall,
  searchDirectory,
  resolveDirectoryUser,
  checkNativePerson,
  directoryError,
  type EmployeeChoice,
  type DirectoryPermissions,
} from './directory';
import { SearchSelect } from './SearchSelect';
export function DirectoryPicker({
  disabled,
  onSelected,
}: {
  disabled?: boolean;
  onSelected: (person: Person) => void;
}) {
  const [keyword, setKeyword] = useState(''),
    [mode, setMode] = useState('auto'),
    [request, setRequest] = useState<{
      keyword: string;
      mode: string;
      page: number;
      revision: number;
    }>(),
    [pending, setPending] = useState<EmployeeChoice | null>(null),
    [busy, setBusy] = useState<string | null>(null),
    [error, setError] = useState('');
  const context = useRef({ disabled }),
    alive = useRef(true),
    cache = useQueryClient();
  context.current = { disabled };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const rights = useQuery({
    queryKey: ['project-app', 'employeeDirectory', 'capabilities'],
    queryFn: async () => (await directoryCall('capabilities')).permissions as DirectoryPermissions,
    retry: false,
    staleTime: 30000,
  });
  const query = useQuery({
    queryKey: ['project-app', 'employeeDirectory', 'search', request],
    enabled: Boolean(request?.keyword && rights.data?.read && !disabled),
    retry: false,
    queryFn: ({ signal }) => searchDirectory(request!.keyword, request!.mode, request!.page, signal),
  });
  function search() {
    if (!keyword.trim() || disabled || busy) return;
    setPending(null);
    setError('');
    setRequest({ keyword: keyword.trim(), mode, page: 1, revision: (request?.revision || 0) + 1 });
  }
  async function choose(employee: EmployeeChoice, provision = false) {
    if (busy || disabled) return;
    setBusy(employee.loginName);
    setError('');
    setPending(null);
    try {
      const result = await resolveDirectoryUser(employee, provision);
      if (!alive.current) return;
      if (context.current.disabled)
        throw directoryError('DIRECTORY_CONTEXT_CHANGED');
      if (result.needsProvision) {
        if (rights.data?.provision) setPending(employee);
        else throw directoryError('EMPLOYEE_NOT_REGISTERED');
        return;
      }
      const native = await checkNativePerson(result.user!);
      if (!alive.current) return;
      if (context.current.disabled)
        throw directoryError('DIRECTORY_CONTEXT_CHANGED');
      cache.setQueryData(['project-app', 'users', 'record', String(native.id)], { data: native });
      void cache.invalidateQueries({ queryKey: ['project-app', 'users'] });
      onSelected(native);
    } catch (e) {
      if (alive.current) setError(messageOf(e));
    } finally {
      if (alive.current) setBusy(null);
    }
  }
  if (rights.isLoading)
    return (
      <div className="directory-hint">
        <LoaderCircle size={14} className="animate-spin" />
        检查集团目录权限…
      </div>
    );
  if (rights.error)
    return (
      <div className="directory-hint" role="alert">
        {messageOf(rights.error)}
        <Button type="button" variant="ghost" size="sm" onClick={() => rights.refetch()}>
          重新检查
        </Button>
      </div>
    );
  if (!rights.data?.read)
    return (
      <div className="directory-hint" role="alert">
        当前角色没有集团目录读取权限，请联系管理员授权。
      </div>
    );
  return (
    <div className="directory-picker">
      <div className="directory-search">
        <input
          type="search"
          aria-label="集团员工姓名或工号"
          placeholder="输入姓名或完整工号"
          value={keyword}
          disabled={disabled || Boolean(busy)}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              search();
            }
          }}
        />
        <SearchSelect
          aria-label="集团目录搜索方式"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          disabled={Boolean(busy)}
        >
          <option value="auto">自动识别</option>
          <option value="name">姓名</option>
          <option value="number">完整工号</option>
        </SearchSelect>
        <Button
          type="button"
          size="sm"
          onClick={search}
          disabled={disabled || !keyword.trim() || query.isFetching || Boolean(busy)}
        >
          <Search size={13} />
          查询
        </Button>
      </div>
      <p className="directory-hint">
        <ShieldCheck size={12} />
        查询后核对姓名、工号与部门，再选择系统用户。
      </p>
      {query.isFetching ? (
        <div className="directory-hint" role="status">
          正在查询集团员工…
        </div>
      ) : query.error ? (
        <div className="form-error" role="alert">
          {messageOf(query.error)}
        </div>
      ) : (
        request && (
          <div className="directory-results">
            {query.data?.items.map((employee) => (
              <article key={employee.loginName}>
                <span className="avatar">{employee.name.slice(-2)}</span>
                <div>
                  <strong>
                    {employee.name}
                    <small>{employee.loginName}</small>
                  </strong>
                  <p>
                    <Building2 size={11} />
                    {employee.department || '未提供部门'}
                    {employee.status ? ' · ' + employee.status : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={Boolean(busy) || disabled}
                  onClick={() => void choose(employee)}
                >
                  {busy === employee.loginName ? '处理中…' : '选择'}
                </Button>
              </article>
            ))}
            {!query.data?.items.length && (
              <p className="directory-hint">没有找到匹配员工，可调整姓名或完整工号重试。</p>
            )}
          </div>
        )
      )}
      {pending && (
        <div className="directory-confirm">
          <strong>
            {pending.name} · {pending.loginName}
          </strong>
          <p>
            该员工尚无本地用户。准备账号后仍需保存业务表单。
          </p>
          <div>
            <Button type="button" size="sm" variant="outline" onClick={() => setPending(null)}>
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={Boolean(busy)}
              onClick={() => void choose(pending, true)}
            >
              准备账号并选择
            </Button>
          </div>
        </div>
      )}
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {request && query.data && (
        <div className="directory-pager">
          <span>
            第 {query.data.pageNum} 页 · 共 {query.data.total} 人
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={request.page <= 1 || Boolean(busy) || query.isFetching}
            onClick={() => setRequest({ ...request, page: request.page - 1 })}
          >
            上一页
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!query.data.hasMore || Boolean(busy) || query.isFetching}
            onClick={() => setRequest({ ...request, page: request.page + 1 })}
          >
            下一页
          </Button>
        </div>
      )}
    </div>
  );
}
