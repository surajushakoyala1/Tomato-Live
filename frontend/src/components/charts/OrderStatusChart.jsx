import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export default function OrderStatusChart({ data }) {
  return (
    <div className="h-[260px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#EAE1D3" />
          <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#5E544B' }} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5E544B' }} />
          <Tooltip
            contentStyle={{
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE1D3',
              borderRadius: '12px',
              boxShadow: '0 8px 24px -10px rgba(31, 26, 23, 0.14)',
              fontSize: '12px',
              color: '#1F1A17',
            }}
          />
          <Bar dataKey="count" fill="#EA4B35" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
