import { useState } from 'react';
import { useTranslate } from '@refinedev/core';
import { Plus } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter } from '@/components/ui/alert-dialog';
import { useRecords, useWrite } from './data';
import { R, type Member, type Project, dateLabel, nameOf, today } from './domain';
import { Avatar, Button, CanAccess, State, useOpen } from './ui';

export function ProjectMemberships({ project, employeeId, onClose }: { project: Project; employeeId: string | null; onClose: () => void }) {
  const projectId = project.id,
    t = useTranslate(),
    write = useWrite(R.members);
  const [removing, setRemoving] = useState<Member | null>(null);
  async function removeMember() {
    if (!removing) return;
    try {
      await write.mutateAsync({ id: removing.id, values: { leave_date: today() } });
      setRemoving(null);
    } catch {
      /* The shared mutation displays the server error. */
    }
  }
  const q = useRecords<Member>(R.members, {
      scope: 'record',
      size: 200,
      allPages: true,
      filters: [{ field: 'project_id', operator: 'eq', value: projectId }],
      appends: ['employee'],
      sort: 'join_date',
    }),
    open = useOpen();
  const members = (q.data?.data || []).filter(m => !employeeId || String(m.employee_id) === employeeId);
  return (
    <Dialog open onOpenChange={open => { if (!open && !write.isPending && !removing) onClose(); }}>
      <DialogContent className="stakeholder-dialog sm:max-w-3xl">
        <DialogTitle>项目成员记录</DialogTitle>
        <DialogDescription>查看成员身份、项目职责、加入及退出记录。成员关系继续用于原有业务资格判断。</DialogDescription>
        <div className="stakeholder-toolbar">
          <CanAccess resource={R.projects} action="update" id={projectId}>
            <CanAccess resource={R.members} action="create">
              <Button size="sm" onClick={() => { onClose(); open('member/create?tab=stakeholders'); }}>
                <Plus size={14} />添加项目成员
              </Button>
            </CanAccess>
          </CanAccess>
        </div>
      <State loading={q.isLoading} error={q.error} empty={!members.length} retry={() => q.refetch()}>
        <div className="member-grid">
          {members.map((m) => (
            <article className="member-card" key={m.id}>
              <Avatar person={m.employee} />
              <strong>{m.project_role || '项目协作'}</strong>
              {(() => {
                const role = m.role_type;
                if (!role) return <small>项目成员</small>;
                const meta =
                  role === 'manager'
                    ? { label: '项目经理', bg: '#f0f5ff', color: '#1d39c4' }
                    : role === 'viewer'
                    ? { label: '观察者', bg: '#f5f5f5', color: '#8c8c8c' }
                    : { label: '项目成员', bg: '#f6ffed', color: '#389e0d' };
                return (
                  <span
                    style={{
                      display: 'inline-block',
                      marginTop: 4,
                      padding: '1px 8px',
                      borderRadius: 10,
                      background: meta.bg,
                      color: meta.color,
                      fontSize: 11,
                    }}
                  >
                    {meta.label}
                  </span>
                );
              })()}
              {m.remark && <p>{m.remark}</p>}
              {m.join_date && <small>{dateLabel(m.join_date)} 加入</small>}
              {m.leave_date ? (
                <small>{t('projectMembers.leftOn', { date: dateLabel(m.leave_date) })}</small>
              ) : String(m.employee_id) === String(project.project_owner_id) ? (
                <small>{t('projectMembers.ownerHelp')}</small>
              ) : (
                <CanAccess resource={R.projects} action="update" id={projectId}>
                  <CanAccess resource={R.members} action="update" id={m.id}>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-label={t('projectMembers.removeFor', { name: nameOf(m.employee) })}
                      onClick={() => setRemoving(m)}
                    >
                      {t('projectMembers.remove')}
                    </Button>
                  </CanAccess>
                </CanAccess>
              )}
            </article>
          ))}
        </div>
      </State>
      <AlertDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open && !write.isPending) setRemoving(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>{t('projectMembers.removeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('projectMembers.removeDescription', { name: nameOf(removing?.employee) })}
          </AlertDialogDescription>
          <AlertDialogFooter>
            <Button variant="outline" disabled={write.isPending} onClick={() => setRemoving(null)}>
              {t('teams.cancel')}
            </Button>
            <Button disabled={write.isPending} onClick={removeMember}>
              {t('projectMembers.confirmRemove')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

