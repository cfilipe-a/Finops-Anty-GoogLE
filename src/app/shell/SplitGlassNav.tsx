import { Plus } from 'lucide-react'
import type { AreaId } from '../navigation'
import { NAV_AREAS } from '../navigation'

interface SplitGlassNavProps {
  activeArea: AreaId
  onSelectArea: (area: AreaId) => void
  onOpenQuickAdd: () => void
}

export function SplitGlassNav({
  activeArea,
  onSelectArea,
  onOpenQuickAdd,
}: SplitGlassNavProps) {
  const activeConfig =
    NAV_AREAS.find((item) => item.id === activeArea) ?? NAV_AREAS[0]

  return (
    <div className="split-dock-bar">
      <nav
        id="mobile-glass-dock"
        aria-label="Navegação principal mobile"
        className="split-dock__capsule"
        data-active-index={String(activeConfig.index)}
      >
        <span className="split-dock__pill" aria-hidden="true" />
        {NAV_AREAS.map((area) => {
          const Icon = area.icon
          const isActive = area.id === activeArea

          return (
            <button
              key={area.id}
              id={`mobile-nav-${area.id}`}
              type="button"
              className="split-dock__tab"
              aria-current={isActive ? 'page' : undefined}
              aria-label={area.label}
              onClick={() => onSelectArea(area.id)}
            >
              <Icon
                size={19}
                strokeWidth={isActive ? 2.25 : 1.85}
                aria-hidden="true"
              />
              <span className="split-dock__label">{area.shortLabel}</span>
            </button>
          )
        })}
      </nav>

      <button
        id="mobile-quick-transaction-fab"
        type="button"
        className="split-dock__orb"
        onClick={onOpenQuickAdd}
        aria-label="Nova movimentação"
      >
        <span className="split-dock__orb-dot" aria-hidden="true" />
        <Plus size={23} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </div>
  )
}
