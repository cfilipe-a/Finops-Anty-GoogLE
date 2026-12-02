import { X } from 'lucide-react'
import type { PointerEvent, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

interface AdaptiveSheetProps {
  id: string
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
}

type DragState = 'idle' | 'pulling' | 'dismiss-ready'

export function AdaptiveSheet({
  id,
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: AdaptiveSheetProps) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
  const onCloseRef = useRef(onClose)
  const dragStartYRef = useRef<number | null>(null)
  const [dragState, setDragState] = useState<DragState>('idle')

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    if (!open) {
      return
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCloseRef.current()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (!open) {
    return null
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragStartYRef.current = event.clientY
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) {
      return
    }
    const deltaY = event.clientY - dragStartYRef.current
    if (deltaY > 68) {
      setDragState('dismiss-ready')
    } else if (deltaY > 18) {
      setDragState('pulling')
    } else {
      setDragState('idle')
    }
  }

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) {
      return
    }
    const deltaY = event.clientY - dragStartYRef.current
    dragStartYRef.current = null
    setDragState('idle')

    if (deltaY > 68) {
      onClose()
    }
  }

  return (
    <div className="sheet-portal" data-testid={`${id}-portal`}>
      <div
        className="sheet-backdrop"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={subtitle ? `${id}-subtitle` : undefined}
        className="sheet-panel"
        data-drag-state={dragState}
      >
        <div
          className="sheet-handle-zone"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          aria-hidden="true"
        >
          <span className="sheet-handle-bar" />
        </div>

        <header className="sheet-header">
          <div className="sheet-header__titles">
            <h2 id={`${id}-title`} className="sheet-header__title">
              {title}
            </h2>
            {subtitle ? (
              <p id={`${id}-subtitle`} className="sheet-header__subtitle">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            id={`${id}-close-btn`}
            type="button"
            className="icon-action-btn"
            onClick={onClose}
            aria-label={`Fechar ${title}`}
          >
            <X size={20} strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        <div className="sheet-body">{children}</div>

        {footer ? <footer className="sheet-footer">{footer}</footer> : null}
      </div>
    </div>
  )
}
