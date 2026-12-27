import { useTranslate } from '@refinedev/core';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { nocobaseClient } from '@nocobase/portal-sdk/client';
import { toast } from 'sonner';
import { PageTitle, State, Button } from '../ui';
import { fieldLabels } from './types';
import { messageOf } from '../domain';
import './system.css';
type Message = {
  id: string;
  title: string;
  content: string;
  status: string;
  receiveTimestamp: number;
  options?: { url?: string };
};
export default function Notifications() {
  const t = useTranslate();
  const [page, setPage] = useState(1),
    q = useQuery({
      queryKey: ['project-notifications', page],
      queryFn: () =>
        nocobaseClient.action<{ messages: Message[] }>('myInAppMessages', 'list', {
          query: { page, pageSize: 20 },
        }),
      refetchInterval: 30000,
      retry: false,
    });
  const rows = q.data?.messages || [];
  async function seen(m: Message) {
    try {
      await nocobaseClient.action('notificationInAppMessages', 'updateMyOwn', {
        method: 'POST',
        query: { filterByTk: m.id },
        body: { status: 'read' },
      });
      await q.refetch();
    } catch (e) {
      toast.error(messageOf(e));
    }
  }
  return (
    <>
      <PageTitle title="站内通知" subtitle="查看发给本人的关键变更消息。" />
      <State loading={q.isLoading} error={q.error} retry={() => q.refetch()} empty={!rows.length}>
        {rows.map((m) => (
          <article className="system-item" key={m.id}>
            <h3>
              {m.title === 'Project plan changed' || m.title === '项目计划发生变更'
                ? t('system.planChanged')
                : m.title}{' '}
              {m.status === 'unread' && <small>未读</small>}
            </h3>
            <p>{readableContent(m)}</p>
            <div className="system-item-heading">
              {m.options?.url && <a href={m.options.url}>打开相关记录</a>}
              {m.status === 'unread' && (
                <Button size="sm" variant="outline" onClick={() => void seen(m)}>
                  标为已读
                </Button>
              )}
            </div>
          </article>
        ))}
      </State>
      <div className="system-item-heading">
        <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
          上一页
        </Button>
        <span>第 {page} 页</span>
        <Button size="sm" variant="outline" disabled={rows.length < 20} onClick={() => setPage(page + 1)}>
          下一页
        </Button>
      </div>
    </>
  );
}

function readableContent(message: Message) {
  if (!['Project plan changed', '项目计划发生变更'].includes(message.title)) return message.content;
  const at = message.content.lastIndexOf('：');
  if (at < 0) return message.content;
  return (
    message.content.slice(0, at + 1) +
    message.content
      .slice(at + 1)
      .split('、')
      .map((key) => fieldLabels[key] || key)
      .join('、')
  );
}
