export function Skeleton({ children = 'Loading chart…', compact = false }) {
  return (
    <div className={compact ? 'skeleton short' : 'skeleton'} role="status">
      <span>{children}</span>
      <i aria-hidden="true" />
      {!compact && <><i aria-hidden="true" /><i aria-hidden="true" /></>}
    </div>
  )
}
