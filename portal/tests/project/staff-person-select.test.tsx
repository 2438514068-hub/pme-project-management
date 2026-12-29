import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { StaffPersonSelect } from '../../src/project/StaffPersonSelect';

const accounts = [
  { id: 5001, name: '张伟', employeeNo: '00120', processCode: 'CF', regionCode: 'C' },
  { id: 5002, name: '张伟', employeeNo: '0012', processCode: 'CF', regionCode: 'E' },
  { id: 5003, name: '李华', employeeNo: '1003', processCode: 'PME', regionCode: 'C' },
];

describe('负责人单选', () => {
  it('姓名可找出同名员工，精确工号优先并保存实际账号 ID', async () => {
    const user = userEvent.setup();
    function Form() {
      const [value,setValue] = useState('');
      return <StaffPersonSelect accounts={accounts} label="任务负责人" value={value} onChange={setValue} required />;
    }
    const {container} = render(<Form />);
    const trigger = screen.getByRole('combobox', {name:'任务负责人'});
    await user.click(trigger);
    const search = screen.getByRole('searchbox', {name:'任务负责人搜索姓名或工号'});
    await user.type(search,'张伟');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.clear(search);
    await user.type(search,'0012');
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('0012 · CF/E');
    await user.click(screen.getAllByRole('option')[0]);
    expect(container.querySelector('select')?.value).toBe('5002');
    expect(trigger).toHaveTextContent('张伟 · 0012');
    await user.click(trigger);
    await user.type(screen.getByRole('searchbox'),'5001');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
  });

  it('副手排除主负责人，并将历史不可选人员明确展示', async () => {
    const user = userEvent.setup();
    render(<StaffPersonSelect accounts={accounts} label="项目PM_副手" value="9000" currentName="历史员工" excludeId={5001} onChange={() => {}} />);
    const trigger = screen.getByRole('combobox', {name:'项目PM_副手'});
    expect(trigger).toHaveTextContent('历史员工（当前不可选）');
    await user.click(trigger);
    expect(screen.getByRole('option', {name:'历史员工（当前不可选）'})).toBeDisabled();
    expect(screen.queryByRole('option', {name:/00120/})).not.toBeInTheDocument();
  });
});
