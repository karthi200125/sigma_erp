import { Metric, Panel, DataTable } from './patterns'

export function DashboardPreview() {
  return (
    <>
      <div className="metrics">
        {['Active weavers', 'Sarees this week', 'Warp available', 'Wages payable'].map((title) => (
          <Metric key={title} title={title} caption="Preview only" />
        ))}
      </div>
      <div className="panels">
        <Panel title="Production performance" wide extra="Sarees received, last 7 days">
          <p className="empty">Dashboard preview. Production data is not connected.</p>
        </Panel>
        <Panel title="Needs attention">
          <p className="empty">Alerts are not connected.</p>
        </Panel>
        <Panel title="Pending material requirements">
          <DataTable
            columns={['Material', 'Required', 'In stock', 'State']}
            rows={[]}
            empty="Materials are not connected."
          />
        </Panel>
        <Panel title="Recent transactions" wide>
          <DataTable
            columns={['Voucher', 'Type', 'Party', 'Amount', 'State']}
            rows={[]}
            empty="Transactions are not connected."
          />
        </Panel>
      </div>
    </>
  )
}
