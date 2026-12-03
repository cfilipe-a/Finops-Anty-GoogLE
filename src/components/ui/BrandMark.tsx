interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg'
  id?: string
}

export function BrandMark({ size = 'md', id }: BrandMarkProps) {
  return (
    <span id={id} className={`brand-mark brand-mark--${size}`}>
      FinOps
      <span className="brand-mark__dot" aria-hidden="true">
        .
      </span>
    </span>
  )
}
