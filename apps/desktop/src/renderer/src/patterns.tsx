import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react'
import { Bell, X, Ellipsis, PanelLeft } from 'lucide-react'
import { Card } from '@saree/ui-desktop'

export function Button({ className = '', ...props }: ComponentProps<'button'>) {
  return <button type="button" className={'control ' + className} {...props} />
}
export function Field(props: ComponentProps<'input'>) {
  return <input className="field" {...props} />
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} onClose={close} aria-label={title}>
      <div className="box-heading">
        <h2>{title}</h2>
        <Button aria-label="Close" onClick={() => ref.current?.close()}>
          <X />
        </Button>
      </div>
      {children}
    </dialog>
  )
}
export function Page({
  title,
  subtitle,
  moduleName,
  collapsed,
  toggle,
  home,
  alerts,
  actions,
  children,
}: {
  title: string
  subtitle?: string | undefined
  moduleName: string
  collapsed: boolean
  toggle: () => void
  home: () => void
  alerts: () => void
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <main tabIndex={0} aria-label={title}>
      <div className="page-heading">
        <Button
          aria-label="Toggle sidebar"
          aria-controls="sidebar"
          aria-expanded={!collapsed}
          onClick={toggle}
        >
          <PanelLeft />
        </Button>
        {subtitle ? (
          <div className="access-heading">
            <h1>{title}</h1>
            <small>{subtitle}</small>
          </div>
        ) : (
          <h1>{title}</h1>
        )}
        <Button aria-label="Alerts" onClick={alerts}>
          <Bell />
        </Button>
      </div>
      <div className="crumb">
        <nav aria-label="Breadcrumb">
          <button onClick={home}>{moduleName}</button> / {title}
        </nav>
        {actions}
      </div>
      {children}
    </main>
  )
}
export function Panel({
  title,
  extra,
  children,
  wide = false,
}: {
  title: string
  extra?: string
  children: ReactNode
  wide?: boolean
}) {
  return (
    <Card className={wide ? 'span-two' : ''}>
      <div className="box-heading">
        <h2>{title}</h2>
        <span>{extra}</span>
      </div>
      {children}
    </Card>
  )
}
export function DataTable({
  columns,
  rows,
  empty,
}: {
  columns: string[]
  rows: { id: string; cells: ReactNode[] }[]
  empty: string
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length ? (
            rows.map((r) => (
              <tr key={r.id}>
                {columns.map((c, i) => (
                  <td key={c}>{r.cells[i]}</td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length} className="empty">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}
export function Metric({
  title,
  value,
  caption,
}: {
  title: string
  value?: string
  caption: string
}) {
  return (
    <Card className="metric">
      <h2>
        {title}
        <Ellipsis aria-hidden />
      </h2>
      <div>
        <strong>{value ?? '—'}</strong>
        <p>{caption}</p>
      </div>
    </Card>
  )
}
