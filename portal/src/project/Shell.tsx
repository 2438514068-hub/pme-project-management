import { WorkspaceBar, WorkspaceScopeProvider } from '@/workspace/workspace';
import { useState, useEffect, type PropsWithChildren } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Boxes, ChevronRight, LogOut, Menu, PanelLeftClose, Settings2 } from 'lucide-react';
import { useMenu, useGetIdentity, useLogout } from '@refinedev/core';
import { useAclState, filterMenuItemsByAcl } from '@nocobase/portal-sdk/acl';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { PageErrorBoundary } from '@/components/app-shell/page-error-boundary';
import { Button } from '@/components/ui/button';
import { nameOf, type Person } from './domain';
import { useStaffMe } from './staff-api';
import { useLegacyDisplayPreferenceMigration } from './display-preferences-api';
import './project.css';
export function Shell({ children }: PropsWithChildren) {
  return (
    <WorkspaceScopeProvider>
      <ProjectWorkspace>{children}</ProjectWorkspace>
    </WorkspaceScopeProvider>
  );
}

function ProjectWorkspace({ children }: PropsWithChildren) {
  const { menuItems } = useMenu(),
    acl = useAclState(),
    location = useLocation(),
    { data: user } = useGetIdentity<Person>(),
    logout = useLogout();
  const staffMe = useStaffMe();
  useLegacyDisplayPreferenceMigration(user?.id);
  const canManageStaff = staffMe.data?.canManageStaff === true;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      document.documentElement.dataset.projectDensity =
        JSON.parse(localStorage.getItem('sample-project-preferences:' + user?.id) || '{}').density ||
        'normal';
    } catch {
      document.documentElement.dataset.projectDensity = 'normal';
    }
  }, [user?.id]);
  const allowed = acl.status === 'ready' ? filterMenuItemsByAcl(menuItems, acl.permissions) : [];
  const current = allowed.find((x) => location.pathname.split('/')[1] === x.route?.slice(1));
  const taskRoutes = ['/mine', '/schedule'];
  const taskCenter = allowed.find((item) => item.route === '/tasks');
  const items = allowed.filter((item) =>
    item.route !== '/preferences' &&
    !(taskCenter && taskRoutes.includes(item.route || '')) &&
    (item.route !== '/staff-permissions' || canManageStaff)
  );
  const selected = taskCenter && taskRoutes.includes(current?.route || '') ? taskCenter : current;
  return (
    <div className="project-app">
      <aside className={'workspace-nav ' + (open ? 'nav-open' : '')}>
        <NavLink className="workspace-brand" to="/" onClick={() => setOpen(false)}>
          <span className="brand-mark">
            <Boxes size={21} />
          </span>
          <span>
            PME 设备项目管理
            <small>PME · 设备协作</small>
          </span>
        </NavLink>
        <button className="mobile-close" aria-label="收起导航" onClick={() => setOpen(false)}>
          <PanelLeftClose size={19} />
        </button>
        <div className="nav-group-label">工作空间</div>
        <nav>
          {items.map((item) => (
            <NavLink
              key={item.name}
              to={item.route || '/'}
              onClick={() => setOpen(false)}
              aria-current={selected === item ? 'page' : undefined}
              className={'nav-link ' + (selected === item ? 'active' : '')}
            >
              {item.meta?.icon}
              <span>{item.meta?.label || item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="nav-bottom">
          <span>权限按项目与任务负责人分配</span>
          <div className="nav-user">
            <span className="avatar">{nameOf(user).slice(-2)}</span>
            <div>
              {nameOf(user)}
              <small>PME 设备项目协作空间</small>
            </div>
            <button aria-label="退出登录" onClick={() => logout.mutate({})}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
      {open && <button className="nav-shade" aria-label="关闭导航遮罩" onClick={() => setOpen(false)} />}
      <div className="workspace-main">
        <header className="workspace-top">
          <div>
            <Button
              variant="ghost"
              size="icon"
              className="mobile-menu"
              aria-label="展开导航"
              onClick={() => setOpen(true)}
            >
              <Menu />
            </Button>
            <span>项目空间</span>
            <ChevronRight size={13} />
            <strong>{selected?.meta?.label || '项目协作'}</strong>
          </div>
          <div>
            <ThemeToggle />
            <NavLink to="/preferences" className="icon-link" aria-label="工作区设置">
              <Settings2 size={17} />
            </NavLink>
            <span className="avatar">{nameOf(user).slice(-2)}</span>
          </div>
        </header>
        <WorkspaceBar />
        <main className="workspace-content">
          <PageErrorBoundary>{children}</PageErrorBoundary>
        </main>
      </div>
    </div>
  );
}
