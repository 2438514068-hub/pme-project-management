import { createRef, useState, type ChangeEvent } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SearchSelect } from '../../src/project/SearchSelect';

const projects = ['P-001 激光焊接', 'P-002 烘烤炉温度整定', 'P-003 注液泵校准', 'P-004 卷绕张力测试'];

function options(values = projects) {
  return (
    <>
      <option value="">请选择</option>
      {values.map((label) => (
        <option key={label} value={label.slice(0, 5)}>
          {label}
        </option>
      ))}
    </>
  );
}

describe('SearchSelect', () => {
  it('每个下拉框独立关联其选项列表，快速切换不会重用列表 ID', async () => {
    const user = userEvent.setup();
    render(<><SearchSelect aria-label="主负责人">{options()}</SearchSelect><SearchSelect aria-label="副手">{options()}</SearchSelect></>);
    const first = screen.getByRole('combobox', { name: '主负责人' });
    const second = screen.getByRole('combobox', { name: '副手' });
    await user.click(first);
    const firstId = first.getAttribute('aria-controls');
    expect(screen.getByRole('listbox', { name: '主负责人' }).id).toBe(firstId);
    await user.keyboard('{Escape}');
    await user.click(second);
    expect(second.getAttribute('aria-controls')).not.toBe(firstId);
    expect(screen.getByRole('listbox', { name: '副手' }).id).toBe(second.getAttribute('aria-controls'));
  });

  it('保留原生表单接口，并通过可搜索的下拉选择选项', async () => {
    const user = userEvent.setup();
    const ref = createRef<HTMLSelectElement>();
    const onChange = vi.fn<(event: ChangeEvent<HTMLSelectElement>) => void>();
    function ControlledSelect() {
      const [selected, setSelected] = useState('');
      return (
        <SearchSelect
          ref={ref}
          name="project"
          aria-label="所属项目"
          value={selected}
          onChange={(event) => {
            onChange(event);
            setSelected(event.target.value);
          }}
        >
          {options()}
        </SearchSelect>
      );
    }
    const { container } = render(
      <ControlledSelect />
    );
    const native = container.querySelector('select') as HTMLSelectElement;
    expect(ref.current).toBe(native);
    expect(native.name).toBe('project');
    expect(native).toHaveAttribute('aria-hidden', 'true');

    const trigger = screen.getByRole('combobox', { name: '所属项目' });
    await user.click(trigger);
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(5);

    const search = screen.getByRole('searchbox', { name: '搜索下拉选项' });
    await user.type(search, '注液泵');
    expect(screen.getAllByRole('option').map((item) => item.textContent)).toEqual(['P-003 注液泵校准']);
    await user.click(screen.getByRole('option', { name: 'P-003 注液泵校准' }));
    expect(native.value).toBe('P-003');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].target).toBe(native);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveTextContent('P-003 注液泵校准');

    await user.click(screen.getByRole('combobox'));
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });

  it('支持按编号、多关键词以及忽略大小写/全半角搜索', async () => {
    const user = userEvent.setup();
    render(
      <SearchSelect aria-label="编号" value="" onChange={() => {}}>
        <option value="1">ＡＢＣ-001 测试项目</option>
        <option value="2">abc-002 样机验证</option>
      </SearchSelect>
    );
    await user.click(screen.getByRole('combobox'));
    const search = screen.getByRole('searchbox');
    await user.type(search, 'abc 002');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('abc-002 样机验证');
    await user.clear(search);
    await user.type(search, '没有这个项目');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('没有匹配的选项')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('找到 0 项');
    await user.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('键盘上下切换并回车选择，跳过禁用项；Escape 关闭', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function ControlledStatus() {
      const [selected, setSelected] = useState('');
      return (
        <SearchSelect
          aria-label="状态"
          value={selected}
          onChange={(event) => {
            onChange(event);
            setSelected(event.target.value);
          }}
        >
          <option value="">请选择</option>
          <option value="todo">待开始</option>
          <option value="in_progress" disabled>
            进行中（不可选）
          </option>
          <option value="completed">已完成</option>
        </SearchSelect>
      );
    }
    const { container } = render(
      <ControlledStatus />
    );
    await user.click(screen.getByRole('combobox'));
    const search = screen.getByRole('searchbox');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect((container.querySelector('select') as HTMLSelectElement).value).toBe('completed');
    await user.click(screen.getByRole('combobox'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
  });

  it('非受控用法更新自身显示，禁用的下拉不会打开', async () => {
    const user = userEvent.setup();
    render(
      <SearchSelect aria-label="区域" defaultValue="C">
        <option value="C">C</option>
        <option value="N">N</option>
      </SearchSelect>
    );
    const combobox = screen.getByRole('combobox');
    expect(combobox).toHaveTextContent('C');
    await user.click(combobox);
    await user.click(screen.getByRole('option', { name: 'N' }));
    expect(combobox).toHaveTextContent('N');

    const { rerender } = render(
      <SearchSelect aria-label="禁止选择" value="x" disabled>
        <option value="x">不可用</option>
      </SearchSelect>
    );
    rerender(
      <SearchSelect aria-label="禁止选择" value="x" disabled>
        <option value="x">不可用</option>
      </SearchSelect>
    );
    const disabled = screen.getByRole('combobox', { name: '禁止选择' });
    expect(disabled).toBeDisabled();
    fireEvent.click(disabled);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
