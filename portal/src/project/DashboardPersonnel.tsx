import { useState } from 'react';
import { ArrowUpRight, Search, UsersRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Section } from './ui';
import { deliveryClass, personnelDelivery, rateLabel, type DashboardRecord } from './dashboard-metrics';

type PersonGroup = ReturnType<typeof personnelDelivery>[number];
type Props = {
  groups: PersonGroup[];
  selected: string;
  day: string;
  canMeasure: boolean;
  noun: string;
  attributionLabel: string;
  onSelect: (id: string) => void;
  onDetail: (title: string, records: DashboardRecord[]) => void;
};

export function DashboardPersonnel({ groups, selected, day, canMeasure, noun, attributionLabel, onSelect, onDetail }: Props) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const filtered = groups.filter(group => group.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const current = Math.min(page, pages);
  return <Section title="人员交付绩效" action={<span className="dashboard-personnel-caption"><UsersRound size={15} />{groups.length} 个分组 · 按{attributionLabel}归属</span>}>
    <div className="dashboard-personnel-tools"><span>点击人员查看其看板，点击指标查看对应明细。</span><label><Search size={15} /><input aria-label="搜索绩效人员" placeholder="搜索人员" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label></div>
    <div className="dashboard-table-wrap"><table className="dashboard-table dashboard-personnel-table">
      <thead><tr><th>{attributionLabel}</th><th>{noun}总数</th><th>已完成</th><th>完成率</th><th>按时完成率</th><th>逾期数量</th><th>逾期率</th><th>明细</th></tr></thead>
      <tbody>{filtered.slice((current - 1) * 10, current * 10).map(group => {
        const { stats, records } = group;
        const completed = records.filter(row => row.state === 'completed');
        const measured = completed.filter(row => ['onTime', 'late'].includes(deliveryClass(row, day)));
        const overdue = records.filter(row => row.state === 'overdue');
        const drill = (label: string, rows: DashboardRecord[]) => onDetail(group.label + ' · ' + label, rows);
        return <tr key={group.id} data-person-id={group.id} className={selected === group.id ? 'dashboard-person-selected' : undefined}>
          <td><button type="button" aria-pressed={selected === group.id} className="dashboard-person-name" onClick={() => onSelect(selected === group.id ? '' : group.id)}>{group.label}</button></td>
          <td><button type="button" onClick={() => drill('全部' + noun, records)}>{stats.total}</button></td>
          <td><button type="button" onClick={() => drill('已完成', completed)}>{stats.states.completed}</button></td>
          <td><button type="button" className="dashboard-person-rate" onClick={() => drill('完成率（有效记录）', records.filter(row => row.state !== 'cancelled'))}><span><b>{rateLabel(stats.completionRate)}</b><small>{stats.states.completed}/{stats.eligible}</small></span><i className="dashboard-progress"><i style={{ width: (stats.completionRate || 0) + '%' }} /></i></button></td>
          <td><button type="button" className="dashboard-person-rate dashboard-person-ontime" onClick={() => drill('按时完成率（可判定记录）', measured)}><span><b>{canMeasure ? rateLabel(stats.onTimeRate) : '—'}</b><small>{canMeasure ? stats.delivery.onTime+'/'+stats.measured : '—'}</small></span><i className="dashboard-progress"><i style={{ width: (canMeasure ? stats.onTimeRate || 0 : 0) + '%' }} /></i></button></td>
          <td><button type="button" className={stats.states.overdue ? 'dashboard-person-overdue' : undefined} onClick={() => drill('已逾期', overdue)}>{stats.states.overdue}</button></td>
          <td><button type="button" onClick={() => drill('逾期率（未结束记录）', records.filter(row => !['completed', 'cancelled'].includes(row.state)))}>{rateLabel(stats.overdueRate)}</button></td>
          <td><button type="button" className="dashboard-person-details" onClick={() => drill('全部' + noun, records)}>查看 <ArrowUpRight size={13} /></button></td>
        </tr>;
      })}</tbody>
    </table>{!filtered.length && <div className="dashboard-empty">当前统计范围内没有符合条件的人员记录</div>}</div>
    {pages > 1 && <div className="dashboard-detail-pager"><Button size="sm" variant="outline" disabled={current === 1} onClick={() => setPage(current - 1)}>上一页</Button><span>{current} / {pages}</span><Button size="sm" variant="outline" disabled={current === pages} onClick={() => setPage(current + 1)}>下一页</Button></div>}
  </Section>;
}
