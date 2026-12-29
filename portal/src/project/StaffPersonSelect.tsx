import { SearchSelect } from './SearchSelect';

export type StaffPersonOption = {
  id: string | number;
  name: string;
  employeeNo?: string;
  processCode?: string;
  regionCode?: string;
};

export function StaffPersonSelect({ accounts, label, value, onChange, id, excludeId, currentName, disabled, required, placeholder = '暂不安排' }: {
  accounts: readonly StaffPersonOption[];
  label: string;
  value?: string | number | null;
  onChange: (id: string) => void;
  id?: string;
  excludeId?: string | number | null;
  currentName?: string;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const selected = String(value ?? '');
  const eligible = accounts.filter(account => String(account.id) !== String(excludeId ?? ''));
  const byId = new Map(eligible.map(account => [String(account.id), account]));
  return <SearchSelect id={id} aria-label={label} value={selected} disabled={disabled} required={required}
    onChange={event => onChange(event.target.value)} searchLabel={label + '搜索姓名或工号'} searchPlaceholder="输入姓名或工号"
    emptyMessage="未找到符合条件的人员" searchTerms={optionId => {
      const account = byId.get(optionId);
      return account ? [account.name, account.employeeNo || ''] : [];
    }}>
    <option value="">{placeholder}</option>
    {selected && !byId.has(selected) && <option value={selected} disabled>{currentName || '账号 ' + selected}（当前不可选）</option>}
    {eligible.map(account => <option key={account.id} value={String(account.id)}>{account.name} · {account.employeeNo || '工号未登记'}{account.processCode || account.regionCode ? ' · '+[account.processCode, account.regionCode].filter(Boolean).join('/') : ''}</option>)}
  </SearchSelect>;
}
