import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskSearchBox } from '../../src/project/TaskSearchBox';

describe('TaskSearchBox', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const input = () => screen.getByRole('searchbox', { name: '搜索任务' });

  it('停止输入后才提交，连续输入只查询最后一次', () => {
    const onChange = vi.fn();
    const view = render(<TaskSearchBox value="" onChange={onChange} />);
    fireEvent.change(input(), { target: { value: '试' } });
    act(() => vi.advanceTimersByTime(200));
    fireEvent.change(input(), { target: { value: '试装' } });
    act(() => vi.advanceTimersByTime(299));
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('试装');
    view.rerender(<TaskSearchBox value="试装" onChange={onChange} />);
    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('输入法组合期间不查询，结束后才提交最终中文文本', () => {
    const onChange = vi.fn();
    render(<TaskSearchBox value="" onChange={onChange} />);
    fireEvent.compositionStart(input());
    fireEvent.change(input(), { target: { value: 'shi' } });
    act(() => vi.advanceTimersByTime(1000));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input(), { target: { value: '试装' } });
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledWith('试装');
  });

  it('回车立即提交，Escape 清空，外部重置同步输入框', () => {
    const onChange = vi.fn();
    const view = render(<TaskSearchBox value="" onChange={onChange} />);
    fireEvent.change(input(), { target: { value: '试装' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('试装');
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(input()).toHaveValue('');
    expect(onChange).toHaveBeenLastCalledWith('');
    view.rerender(<TaskSearchBox value="旧条件" onChange={onChange} />);
    expect(input()).toHaveValue('旧条件');
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});
