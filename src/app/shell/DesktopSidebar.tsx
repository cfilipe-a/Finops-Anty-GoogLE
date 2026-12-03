import { PanelLeftClose, PanelLeftOpen, Plus } from 'lucide-react'
import { BrandMark } from '../../components/ui/BrandMark'
import type { AreaId } from '../navigation'
import { NAV_AREAS } from '../navigation'

interface DesktopSidebarProps {
  activeArea: AreaId
  collapsed: boolean
  onSelectArea: (area: AreaId) => void
  onToggleCollapse: () => void
  onOpenQuickTransaction: () => void
}

export function DesktopSidebar({
  activeArea,
  collapsed,
  onSelectArea,
  onToggleCollapse,
  onOpenQuickTransaction,
}: DesktopSidebarProps) {
  return (
    <aside
      id="desktop-sidebar"
      aria-label="Navegação principal desktop"
      className="desktop-sidebar"
      data-collapsed={String(collapsed)}
    >
      <div className="desktop-sidebar__header">
        <BrandMark size={collapsed ? 'sm' : 'md'} id="desktop-brand-mark" />
        {!collapsed ? (
          <button
            id="sidebar-collapse-btn"
            type="button"
            className="icon-action-btn"
            onClick={onToggleCollapse}
            aria-label="Recolher barra lateral"
            title="Recolher barra lateral"
          >
            <PanelLeftClose size={18} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div className="desktop-sidebar__quick-action">
        <button
          id="desktop-quick-transaction-btn"
          type="button"
          className="desktop-sidebar__quick-btn"
          onClick={onOpenQuickTransaction}
          aria-label="Nova movimentação"
          title="Nova movimentação"
        >
          <Plus size={18} strokeWidth={2.3} aria-hidden="true" />
          {!collapsed ? <span>Nova movimentação</span> : null}
        </button>
      </div>

      <nav className="desktop-sidebar__nav" aria-label="Áreas do FinOps">
        {NAV_AREAS.map((area) => {
          const Icon = area.icon
          const isActive = area.id === activeArea

          return (
            <button
              key={area.id}
              id={`desktop-nav-${area.id}`}
              type="button"
              className="desktop-sidebar__link"
              aria-current={isActive ? 'page' : undefined}
              aria-label={collapsed ? area.label : undefined}
              title={collapsed ? area.label : undefined}
              onClick={() => onSelectArea(area.id)}
            >
              <Icon
                size={19}
                strokeWidth={isActive ? 2.2 : 1.85}
                aria-hidden="true"
              />
              {!collapsed ? <span>{area.label}</span> : null}
              {!collapsed && isActive ? (
                <span className="desktop-sidebar__active-dot" aria-hidden="true" />
              ) : null}
            </button>
          )
        })}
      </nav>

      <div className="desktop-sidebar__footer">
        {collapsed ? (
          <button
            id="sidebar-expand-btn"
            type="button"
            className="desktop-sidebar__link"
            onClick={onToggleCollapse}
            aria-label="Expandir barra lateral"
            title="Expandir barra lateral"
          >
            <PanelLeftOpen size={18} aria-hidden="true" />
          </button>
        ) : (
          <button
            id="sidebar-footer-collapse-btn"
            type="button"
            className="desktop-sidebar__link"
            onClick={onToggleCollapse}
          >
            <PanelLeftClose size={18} aria-hidden="true" />
            <span>Recolher menu</span>
          </button>
        )}
      </div>
    </aside>
  )
}
