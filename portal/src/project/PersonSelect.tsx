import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DirectoryPicker } from './DirectoryPicker';
import { workflowAction, type WorkflowAccount } from './workflow-api';
export function PersonSelect({
  id,
  value,
  onChange,
  disabled,
  label = '负责人',
}: {
  id?: string;
  value?: string | number | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  label?: string;
}) {
  const [sourceType, setSourceType] = useState<'native' | 'group'>('native');
  const [search, setSearch] = useState('');
  const people = useQuery({
    queryKey: ['workflow', 'accounts'],
    queryFn: async () => (await workflowAction<{ accounts: WorkflowAccount[] }>('accounts')).accounts,
    enabled: !disabled && sourceType === 'native',
  });
  const accounts = people.data || [];
  const rows = accounts.filter((account) =>
    `${account.name} ${account.employee_no || ''}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  const selected = accounts.find((account) => String(account.id) === String(value));
  return (
    <div className="person-selector">
      <div className="person-source-tabs">
        <button
          type="button"
          className={sourceType === 'native' ? 'active' : ''}
          onClick={() => setSourceType('native')}
        >
          系统用户
        </button>
        <button
          type="button"
          className={sourceType === 'group' ? 'active' : ''}
          onClick={() => setSourceType('group')}
        >
          集团员工
        </button>
      </div>
      {sourceType === 'group' ? (
        <DirectoryPicker
          disabled={disabled}
          onSelected={(person) => {
            onChange(String(person.id));
            setSourceType('native');
          }}
        />
      ) : (
        <div className="person-native">
          <input
            type="search"
            aria-label={'搜索' + label}
            placeholder="按姓名或账号搜索"
            value={search}
            disabled={disabled}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
          />
          <select
            id={id}
            value={value || ''}
            disabled={disabled || people.isLoading}
            onChange={(e) => onChange(e.target.value || null)}
          >
            <option value="">暂不安排</option>
            {selected && !rows.some((account) => String(account.id) === String(value)) && (
              <option value={String(selected.id)}>{selected.name}</option>
            )}
            {rows.map((account) => (
              <option key={account.id} value={String(account.id)}>
                {account.name}
                {account.employee_no ? ' · ' + account.employee_no : ''}
              </option>
            ))}
          </select>
          {people.error && (
            <p className="form-error" role="alert">
              员工查询未完成，请检查用户读取权限。
            </p>
          )}
        </div>
      )}
    </div>
  );
}
