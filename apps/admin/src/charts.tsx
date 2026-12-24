import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts'
import { Card } from '@saree/ui-desktop'
import type { Row } from '@saree/api-contracts/admin'
import { Empty } from './table'
export default function Charts({ row }: { row: Row }) {
  return (
    <div className="charts">
      {(['trend', 'breakdown'] as const).map((k) => (
        <Card key={k}>
          <h2>{k === 'trend' ? 'Company registrations' : 'Subscription status'}</h2>
          {Array.isArray(row[k]) ? (
            <ResponsiveContainer width="100%" height={190}>
              <BarChart data={row[k]}>
                <XAxis dataKey={k === 'trend' ? 'month' : 'status'} />
                <YAxis allowDecimals={false} width={40} />
                <Tooltip />
                <Bar
                  dataKey={k === 'trend' ? 'registrations' : 'total'}
                  fill="var(--primary)"
                  maxBarSize={42}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Empty />
          )}
        </Card>
      ))}
    </div>
  )
}
