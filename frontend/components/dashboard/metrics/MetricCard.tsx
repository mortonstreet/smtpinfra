'use client';

import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ArrowUp, ArrowDown, Minus } from 'lucide-react';
import type { MetricValue, ChangeDirection } from '@shared/types/src';

interface MetricCardProps {
  label: string;
  value: MetricValue;
  format?: 'number' | 'percent';
  invertChange?: boolean;
}

function formatValue(value: number, format: 'number' | 'percent'): string {
  if (format === 'percent') {
    return `${value.toFixed(1)}%`;
  }
  return value.toLocaleString();
}

function getChangeIcon(direction?: ChangeDirection) {
  switch (direction) {
    case 'up':
      return <ArrowUp className="h-3 w-3" />;
    case 'down':
      return <ArrowDown className="h-3 w-3" />;
    default:
      return <Minus className="h-3 w-3" />;
  }
}

function getChangeColor(direction?: ChangeDirection, invertChange?: boolean): string {
  if (!direction || direction === 'flat') return 'text-muted-foreground';

  const isPositive = direction === 'up';
  const isGood = invertChange ? !isPositive : isPositive;

  return isGood ? 'text-green-600' : 'text-red-600';
}

export function MetricCard({ label, value, format = 'number', invertChange = false }: MetricCardProps) {
  const formattedValue = formatValue(value.current, format);
  const changeColor = getChangeColor(value.changeDirection, invertChange);

  return (
    <Card className="py-4">
      <CardContent className="flex flex-col items-center justify-center text-center">
        <span className="text-3xl font-bold tracking-tight">
          {formattedValue}
        </span>
        <span className="text-sm text-muted-foreground mt-1">
          {label}
        </span>
        {value.change !== undefined && (
          <span className={cn('flex items-center gap-1 text-xs mt-2', changeColor)}>
            {getChangeIcon(value.changeDirection)}
            {Math.abs(value.change).toFixed(1)}%
          </span>
        )}
      </CardContent>
    </Card>
  );
}
