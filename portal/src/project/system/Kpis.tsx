import { useState } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { Link, useParams, useOutlet } from 'react-router';
import { AclPage, AclRegion } from '@/extensions/nocobase-acl';
import { useAggregate, useRecord, useRecords } from '../data';
import { PageTitle, Button, CanAccess, useOpen, State, Pager, Section } from '../ui';
import { nameOf, dateLabel } from '../domain';
import { S, eq, percent, fieldLabels, labels } from './types';
import type { Entity } from './types';
import './system.css';
export default function Kpis() {
  const outlet = useOutlet();
  if (outlet) return outlet;
  return (
    <AclPage allOf={[{ resource: S.kpis, action: 'list' }]}>
      <List />
    </AclPage>
  );
}
function List() {
  const open = useOpen();
  const [page, setPage] = useState(1);
  const q = useRecords<Entity>(S.kpis, { page, sort: '-year', appends: ['owner', 'department'] });
  const identity = useGetIdentity<{ roles?: Array<{ name?: string }> }>();
  const admin = Boolean(identity.data?.roles?.some((role) => role.name === 'root' || role.name === 'admin'));
  const counts = useAggregate(S.links, ['kpiId']);
  return (
    <>
      <PageTitle title="KPI 台账" subtitle="按年度维护指标计划与实际达成，项目贡献独立填报。">
        <CanAccess resource={S.kpis} action="create">
          {admin && (
          <Button onClick={() => open('create')}>新增 KPI</Button>
          )}
        </CanAccess>
      </PageTitle>
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!q.data?.data.length}>
        <div className="system-cards canonical-kpi-grid">
          {q.data?.data.map((k) => {
            const count = counts.data?.find((v) => String(v.kpiId) === String(k.id));
            return (
              <article className="panel canonical-kpi-card" key={k.id} data-testid="canonical-kpi-card">
                <header>
                  <div>
                    <small>{k.year} · {k.department?.title || '部门指标'}</small>
                    <h2><Link to={String(k.id)}>{k.title}</Link></h2>
                  </div>
                  <span className="canonical-kpi-rating">达成 {percent(k.achievement)}</span>
                </header>
                <dl className="canonical-kpi-values">
                  <div><dt>年度目标</dt><dd>{k.target_value || '—'}</dd></div>
                  <div><dt>实际达成</dt><dd>{k.actual_value || '—'}</dd></div>
                  <div><dt>指标权重</dt><dd>{percent(k.weight)}</dd></div>
                </dl>
                <p className="form-help">负责人：{nameOf(k.owner)} · 填报日期：{dateLabel(k.report_date)}</p>
                <footer>
                  <AclRegion resource={S.links} action="list">
                    <span>支撑项目 {counts.isLoading ? '…' : counts.error ? '加载失败' : Number(count?.count || 0)} 个</span>
                  </AclRegion>
                  <Link to={String(k.id)}>查看详情与填报历史 →</Link>
                </footer>
              </article>
            );
          })}
        </div>
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
      <AclRegion resource={S.links} action="list">
        <State error={counts.error} retry={() => counts.refetch()} />
      </AclRegion>
    </>
  );
}

export function KpiDetail() {
  const { kpiId } = useParams();
  return (
    <AclPage allOf={[{ resource: S.kpis, action: 'get', id: kpiId }]}>
      <Detail />
    </AclPage>
  );
}
function Detail() {
  const open = useOpen();
  const identity = useGetIdentity<{ id?: string | number; roles?: Array<{ name?: string }> }>();
  const admin = Boolean(identity.data?.roles?.some((role) => role.name === 'root' || role.name === 'admin'));
  const { kpiId } = useParams(),
    outlet = useOutlet(),
    q = useRecord<Entity>(S.kpis, kpiId, ['owner', 'department', 'parent_kpi']),
    k = q.data?.data;
  return (
    <>
      <div inert={Boolean(outlet)}>
        <Link className="back-link" to="/kpis">
          返回 KPI 台账
        </Link>
        <State loading={q.isLoading} error={q.error} retry={() => q.refetch()}>
          {k && (
            <>
              <PageTitle
                title={k.title || 'KPI'}
                subtitle={`${k.year} · ${k.department?.title || ''} · ${nameOf(k.owner)}`}
              >
                <CanAccess resource={S.kpis} action="update" id={k.id}>
                  {admin && <Button variant="outline" onClick={() => open('edit')}>编辑计划</Button>}
                  {(admin || String(k.ownerId ?? '') === String(identity.data?.id ?? '')) && (
                  <Button onClick={() => open('report')}>填报实际</Button>
                  )}
                </CanAccess>
              </PageTitle>
              <div className="system-cards">
                <Section title="年度计划">
                  <p>{(k.metric_definition as string) || '尚未填写口径'}</p>
                  <p>目标：{k.target_value || '—'}</p>
                  <p>预期交付：{k.expected_delivery || '—'}</p>
                  <p>权重：{percent(k.weight)}</p>
                </Section>
                <Section title="人工汇总达成">
                  <strong className="system-rate">{percent(k.achievement)}</strong>
                  <p>{k.actual_value || '尚未填报'}</p>
                  <p>{k.agreement_note || '由 KPI 负责人和项目管理人工确认。'}</p>
                  <small>填报日期：{dateLabel(k.report_date)}</small>
                </Section>
              </div>
              <AclRegion resource={S.links} action="list">
                <KpiLinks kpiId={k.id} />
              </AclRegion>
              <AclRegion resource={S.updates} action="list">
                <History resource={S.updates} filterField="kpiId" value={k.id} />
              </AclRegion>
            </>
          )}
        </State>
      </div>
      {outlet}
    </>
  );
}
function KpiLinks({ kpiId }: { kpiId: Entity['id'] }) {
  const [page, setPage] = useState(1),
    q = useRecords<Entity>(S.links, {
      page,
      filters: [eq('kpiId', kpiId)],
      appends: ['project'],
    });
  return (
    <Section title="支撑项目及独立贡献">
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!q.data?.data.length}>
        {q.data?.data.map((l) => (
          <div className="system-line" key={l.id}>
            <Link to={'/projects/' + l.project_id + '?tab=kpis'}>
              {l.project?.project_name || '支撑项目'}
            </Link>
            <span>
              目标 {l.target_value || '—'} · 实际 {l.actual_value || '—'} · 达成 {percent(l.achievement)} ·
              权重 {percent(l.weight)}
            </span>
          </div>
        ))}
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
    </Section>
  );
}
export function History({
  resource,
  filterField,
  value,
}: {
  resource: string;
  filterField: string;
  value: Entity['id'];
}) {
  const [page, setPage] = useState(1),
    q = useRecords<Entity>(resource, {
      page,
      sort: '-createdAt',
      filters: [eq(filterField, value)],
      appends: resource === S.changes ? ['actor'] : ['createdBy'],
    });
  return (
    <Section title={resource === S.changes ? '修改记录' : '填报历史'}>
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!q.data?.data.length}>
        {q.data?.data.map((r) => (
          <details className="system-history" key={r.id}>
            <summary>
              {dateLabel(r.createdAt)} ·{' '}
              {r.actor ? nameOf(r.actor) : labels[r.kind || ''] || labels[r.action || ''] || '记录'} ·{' '}
              {(r.changed_fields || []).map((f) => fieldLabels[f] || f).join('、')}{' '}
              {r.notification_status && <span>{labels[r.notification_status] || r.notification_status}</span>}
            </summary>
            <div className="system-history-values">
              {(r.changed_fields || []).map((f) => (
                <p key={f}>
                  <strong>{fieldLabels[f] || f}：</strong>
                  {resource === S.changes
                    ? `${String(r.before_values?.[f] ?? '空')} → ${String(r.after_values?.[f] ?? '空')}`
                    : String(r.snapshot?.[f] ?? '空')}
                </p>
              ))}
              {r.notification_reason && <p role="alert">{r.notification_reason}</p>}
            </div>
          </details>
        ))}
        <Pager page={page} total={q.data?.total || 0} onChange={setPage} />
      </State>
    </Section>
  );
}
