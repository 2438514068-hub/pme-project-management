import { createContext, useContext, useState, type PropsWithChildren } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import './workspace.css';
import {
  emptyWorkspaceScope,
  normalizeWorkspaceScope,
  processOptions,
  regionOptions,
  workspaceScopeFilter,
  usesAdvancedListFilters,
  type WorkspaceScope,
} from '@/project/workspace-scope';
export const id=(v:unknown)=>{if(typeof v==='number'&&!Number.isSafeInteger(v))throw Error('记录ID超出安全范围');return v==null?'':String(v)};
// A scope is a temporary filter for the current workspace, never a saved account preference.
const ScopeContext = createContext<{ scope: WorkspaceScope; changeScope: (next: WorkspaceScope) => void }>({
  scope: emptyWorkspaceScope,
  changeScope: (next) => {
    void next;
  },
});

export function WorkspaceScopeProvider({ children }: PropsWithChildren) {
  const [scope, changeScope] = useState(emptyWorkspaceScope);
  return <ScopeContext.Provider value={{ scope, changeScope }}>{children}</ScopeContext.Provider>;
}

export function useScopeFilter(resource: string, mode: 'workspace' | 'record' = 'workspace') {
  const scope = useWorkspaceScope();
  const { pathname } = useLocation();
  return mode === 'record' || usesAdvancedListFilters(pathname) ? {} : workspaceScopeFilter(resource, scope);
}

export function useWorkspaceScope() {
  return useContext(ScopeContext).scope;
}

export function useWorkspaceCrudFilters(resource: string, mode?: 'workspace' | 'record') {
  const filters = useScopeFilter(resource, mode);
  return Object.entries(filters).map(([field, value]) => ({ field, operator: 'eq' as const, value }));
}

const listFilters = ['q', 'status', 'type', 'archived', 'group', 'owner', 'priority', 'team', 'unassigned', 'due', 'tf', 'pf', 'page'];

function useFilterControls() {
  const { scope, changeScope } = useContext(ScopeContext);
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const advanced = usesAdvancedListFilters(location.pathname);
  const scoped = Boolean(scope.processCode || scope.regionCode);
  function update(next: WorkspaceScope, clearList = false) {
    changeScope(normalizeWorkspaceScope(next));
    const search = new URLSearchParams(params);
    for (const key of clearList ? listFilters : ['page']) search.delete(key);
    if (search.toString() !== params.toString()) {
      navigate({ search: search.toString(), hash: location.hash }, { replace: true, state: location.state });
    }
  }
  return { scope, scoped, update, advanced, hasFilters: listFilters.some(key => params.get(key)) };
}

export function ResetFilters() {
  const { scoped, hasFilters, update, advanced, scope } = useFilterControls();
  if (!hasFilters && (!scoped || advanced)) return null;
  return (
    <button type="button" className="dw-reset" onClick={() => update(advanced ? scope : emptyWorkspaceScope, true)}>
      <RotateCcw size={14} aria-hidden />
      重置筛选
    </button>
  );
}

export function WorkspaceBar() {
  const { scope, scoped, update, advanced } = useFilterControls();
  if (advanced) return null;
  return (
    <div className="dw-bar" data-filtered={scoped}>
      <span className="dw-brand"><SlidersHorizontal size={15} aria-hidden />项目范围</span>
      <div className="dw-context">
        <label>
          <span>制程</span>
          <select aria-label="当前制程" value={scope.processCode}
            onChange={e => update({ ...scope, processCode: e.target.value })}>
            <option value="">全部制程</option>
            {Object.entries(processOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span>区域</span>
          <select aria-label="当前区域" value={scope.regionCode}
            onChange={e => update({ ...scope, regionCode: e.target.value })}>
            <option value="">全部区域</option>
            {Object.entries(regionOptions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      {scoped && (
        <button type="button" className="dw-reset" onClick={() => update(emptyWorkspaceScope)}>
          <RotateCcw size={14} aria-hidden />
          全部范围
        </button>
      )}
    </div>
  );
}

