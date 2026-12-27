import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { today } from '../../src/project/domain';
import { remainingDaysDisplay, remainingDaysValue } from '../../src/project/schedule-countdown';
import { delayUntilNextBusinessDay, useBusinessDay } from '../../src/project/use-business-day';

afterEach(() => {
  vi.useRealTimers();
});

describe('计划日期剩余天数', () => {
  it('按自然日返回整数，包含当天、逾期与跨月跨年', () => {
    expect(remainingDaysValue('2026-12-25', 'in_progress', '2026-12-20')).toBe(5);
    expect(remainingDaysValue('2026-12-20', 'not_started', '2026-12-20')).toBe(0);
    expect(remainingDaysValue('2026-12-19', 'in_progress', '2026-12-20')).toBe(-1);
    expect(remainingDaysValue('2027-01-03', 'paused', '2026-12-28')).toBe(6);
    expect(remainingDaysValue('2027-01-03T08:00:00.000Z', 'paused', '2026-12-28')).toBe(6);
  });

  it('已完成、已取消、未安排或非法日期不返回可计算的天数', () => {
    expect(remainingDaysValue('2026-12-19', 'completed', '2026-12-20')).toBeNull();
    expect(remainingDaysValue('2026-12-19', 'cancelled', '2026-12-20')).toBeNull();
    expect(remainingDaysValue(null, 'in_progress', '2026-12-20')).toBeNull();
    expect(remainingDaysValue('', 'in_progress', '2026-12-20')).toBeNull();
    expect(remainingDaysValue('待定', 'in_progress', '2026-12-20')).toBeNull();
    expect(remainingDaysValue('2026-02-30', 'in_progress', '2026-12-20')).toBeNull();
    expect(remainingDaysValue('2026-12-21', 'in_progress', '2026-02-30')).toBeNull();
  });

  it('按当前状态给出不同文案和色调，空值沿用统一占位', () => {
    expect(remainingDaysDisplay('2026-12-22', 'in_progress', '2026-12-20')).toEqual({
      days: 2,
      label: '剩余 2 天',
      tone: 'upcoming',
    });
    expect(remainingDaysDisplay('2026-12-20', 'not_started', '2026-12-20')).toEqual({
      days: 0,
      label: '今天到期',
      tone: 'today',
    });
    expect(remainingDaysDisplay('2026-12-19', 'delayed', '2026-12-20')).toEqual({
      days: -1,
      label: '已逾期 1 天',
      tone: 'overdue',
    });
    expect(remainingDaysDisplay('2026-12-19', 'completed', '2026-12-20')).toEqual({
      days: null,
      label: '—',
      tone: 'unavailable',
    });
  });

  it('默认日期取上海自然日，跨 UTC 零点后切换到新一天', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T15:59:59.000Z'));
    expect(today()).toBe('2026-12-20');
    expect(remainingDaysDisplay('2026-12-21', 'in_progress')).toMatchObject({ label: '剩余 1 天', tone: 'upcoming' });
    vi.setSystemTime(new Date('2026-12-20T16:00:00.000Z'));
    expect(today()).toBe('2026-12-21');
    expect(remainingDaysDisplay('2026-12-21', 'in_progress')).toMatchObject({ label: '今天到期', tone: 'today' });
  });
});

describe('上海业务日自动刷新', () => {
  it('在下一次上海零点后刷新，并为略晚的计时器回调留出余量', () => {
    const lateEvening = new Date('2026-12-20T15:59:59.000Z').getTime();
    expect(delayUntilNextBusinessDay(lateEvening)).toBe(1250);
    expect(delayUntilNextBusinessDay(lateEvening + 500)).toBe(1000);
    expect(delayUntilNextBusinessDay(new Date('2026-12-20T16:00:00.000Z').getTime())).toBe(86400250);
    expect(delayUntilNextBusinessDay(new Date('2026-12-31T15:59:59.000Z').getTime())).toBe(1250);
  });

  it('页面保持打开时自动跨日，组件卸载后清理定时器', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T15:59:59.000Z'));
    const { result, unmount } = renderHook(() => useBusinessDay());
    expect(result.current).toBe('2026-12-20');
    act(() => vi.advanceTimersByTime(1249));
    expect(result.current).toBe('2026-12-20');
    act(() => vi.advanceTimersByTime(1));
    expect(result.current).toBe('2026-12-21');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('休眠或切回页面后通过窗口焦点立即校准日期', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'));
    const { result, unmount } = renderHook(() => useBusinessDay());
    expect(result.current).toBe('2026-12-20');
    vi.setSystemTime(new Date('2026-12-21T01:00:00.000Z'));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current).toBe('2026-12-21');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
