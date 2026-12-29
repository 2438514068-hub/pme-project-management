import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DirectoryPicker } from './DirectoryPicker';
import { workflowAction, type WorkflowAccount } from './workflow-api';
import { StaffPersonSelect } from './StaffPersonSelect';
export function PersonSelect({
  id,
  value,
  onChange,
  disabled,
  label = '负责人',
  rosterOnly = true,
  excludeId,
  currentName,
  required = false,
}: {
  id?: string;
  value?: string | number | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  label?: string;
  rosterOnly?: boolean;
  excludeId?: string | number | null;
  currentName?: string;
  required?: boolean;
}) {
  const [sourceType, setSourceType] = useState<'native' | 'group'>('native');
  const useDirectory = !rosterOnly && sourceType === 'group';
  const people = useQuery({
    queryKey: ['workflow', 'accounts'],
    queryFn: async () => (await workflowAction<{ accounts: WorkflowAccount[] }>('accounts')).accounts,
    enabled: !disabled && !useDirectory,
  });
  const accounts = (people.data || []).map(account => ({ id:account.id, name:account.name, employeeNo:account.employee_no }));
  return (
    <div className="person-selector">
      {!rosterOnly && <div className="person-source-tabs">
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
      </div>}
      {useDirectory ? (
        <DirectoryPicker
          disabled={disabled}
          onSelected={(person) => {
            onChange(String(person.id));
            setSourceType('native');
          }}
        />
      ) : (
        <div className="person-native">
          <StaffPersonSelect
            id={id}
            label={label}
            accounts={accounts}
            value={value}
            excludeId={excludeId}
            currentName={currentName}
            required={required}
            placeholder={required ? '请选择人员' : '暂不安排'}
            disabled={disabled || people.isLoading}
            onChange={id => onChange(id || null)}
          />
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
