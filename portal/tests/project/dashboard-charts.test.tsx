import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DashboardRateChart, DashboardStatusChart, DashboardTrend } from '../../src/project/DashboardCharts';
import { monthlyDelivery, type DashboardRecord } from '../../src/project/dashboard-metrics';

describe('看板图表数据标签', () => {
  it('状态圆环为实际有数据的状态显示数量和比例，并保留零值明细入口', () => {
    const onDetail = vi.fn();
    const { container } = render(<DashboardStatusChart noun="项目" total={5} onDetail={onDetail} segments={[
      { key: 'todo', title: '待开始', count: 0, color: '#999' },
      { key: 'completed', title: '已完成', count: 2, color: '#16866d' },
      { key: 'overdue', title: '已逾期', count: 3, color: '#e0645a' },
    ]} />);
    expect(container.querySelector('[data-status="completed"]')).toHaveTextContent('2 · 40.0%');
    expect(container.querySelector('[data-status="overdue"]')).toHaveTextContent('3 · 60.0%');
    expect(container.querySelector('[data-status="todo"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '待开始 0 项，占比 0.0%' }));
    expect(onDetail).toHaveBeenCalledWith('todo');
  });

  it('完成率圆环显示真实分子与分母，空分母用无有效数据表示', () => {
    const { rerender } = render(<DashboardRateChart kind="completion" title="项目完成率" count={3} total={8} rate={37.5} note="已完成 3 / 有效 8" color="#16866d" onClick={() => {}} />);
    const ring = screen.getByRole('img');
    expect(within(ring).getByText('37.5%')).toBeVisible();
    expect(within(ring).getByText('3 / 8')).toBeVisible();
    rerender(<DashboardRateChart kind="completion" title="项目完成率" count={0} total={0} rate={null} note="已完成 0 / 有效 0" color="#16866d" onClick={() => {}} />);
    expect(screen.getByText('暂无有效数据')).toBeVisible();
    expect(screen.getByRole('img').querySelector('.dashboard-ring-segment')).toBeNull();
  });

  it('趋势柱顶标记数量，零值与完成分类也展示精确数据', () => {
    const record: DashboardRecord = { id:'1', name:'测试项目', state:'completed', planned:'2026-12-20', actual:'2026-12-19', process:'PME', region:'C', archived:false, ownerId:null, ownerName:'', deputyId:null, deputyName:'' };
    const onDetail = vi.fn();
    const { container } = render(<DashboardTrend trend={monthlyDelivery([record], '2026-12-27', 2)} rangeSelected={false} canMeasure onDetail={onDetail} />);
    const counts = [...container.querySelectorAll('.dashboard-bar-count')].map(element => element.textContent);
    expect(counts).toEqual(['0','0','1','1']);
    const breakdown = container.querySelectorAll('.dashboard-month-breakdown');
    expect(breakdown[1]).toHaveTextContent('100');
    expect(breakdown[1].querySelector('[title="按时完成 1"]')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name:'2026-12 实际完成 1' }));
    expect(onDetail).toHaveBeenCalledWith('2026-12 实际完成', [record]);
  });
});
