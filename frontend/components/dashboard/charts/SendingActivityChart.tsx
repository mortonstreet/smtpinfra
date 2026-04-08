'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import type { TimeSeriesPoint } from '@shared/types/src';

interface SendingActivityChartProps {
  data: TimeSeriesPoint[];
  granularity: 'hour' | 'day' | 'week';
}

function formatDate(dateString: string, granularity: 'hour' | 'day' | 'week'): string {
  const date = new Date(dateString);
  if (granularity === 'hour') {
    return date.toLocaleTimeString('en-US', { hour: 'numeric' });
  }
  if (granularity === 'week') {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString('en-US', { weekday: 'short' });
}

const chartColors = {
  sent: '#6366f1',
  delivered: '#22c55e',
  opened: '#f59e0b',
  clicked: '#ec4899',
  replied: '#8b5cf6',
  bounced: '#ef4444',
};

export function SendingActivityChart({ data, granularity }: SendingActivityChartProps) {
  const formattedData = data.map((point) => ({
    ...point,
    formattedDate: formatDate(point.date, granularity),
  }));

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Sending Activity</CardTitle>
      </CardHeader>
      <CardContent className="min-w-0">
        <div className="h-[300px] min-h-[300px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={300}>
            <LineChart data={formattedData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
              <XAxis
                dataKey="formattedDate"
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                className="text-muted-foreground"
              />
              <YAxis
                tick={{ fontSize: 12 }}
                tickLine={false}
                axisLine={false}
                className="text-muted-foreground"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: 'hsl(var(--card))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: '6px',
                }}
                labelStyle={{ fontWeight: 600 }}
              />
              <Legend />
              <Line
                type="monotone"
                dataKey="sent"
                name="Sent"
                stroke={chartColors.sent}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Line
                type="monotone"
                dataKey="opened"
                name="Opened"
                stroke={chartColors.opened}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Line
                type="monotone"
                dataKey="replied"
                name="Replied"
                stroke={chartColors.replied}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
