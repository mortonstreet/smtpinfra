'use client';

interface CampaignProgressCircleProps {
  progress: number; // 0-100
  size?: number;
  strokeWidth?: number;
  showPercentage?: boolean;
  color?: 'primary' | 'green' | 'amber' | 'red';
  className?: string;
}

export function CampaignProgressCircle({
  progress,
  size = 40,
  strokeWidth = 4,
  showPercentage = true,
  color = 'primary',
  className = '',
}: CampaignProgressCircleProps) {
  const normalizedProgress = Math.min(Math.max(progress, 0), 100);
  const radius = (size - strokeWidth) / 2;
  const circumference = radius * 2 * Math.PI;
  const offset = circumference - (normalizedProgress / 100) * circumference;

  const colorClasses = {
    primary: 'text-neutral-900',
    green: 'text-green-500',
    amber: 'text-amber-500',
    red: 'text-red-500',
  };

  const bgColorClasses = {
    primary: 'text-gray-200',
    green: 'text-green-100',
    amber: 'text-amber-100',
    red: 'text-red-100',
  };

  return (
    <div className={`relative inline-flex items-center justify-center ${className}`}>
      <svg width={size} height={size} className="-rotate-90">
        {/* Background circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className={bgColorClasses[color]}
        />
        {/* Progress circle */}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className={`${colorClasses[color]} transition-all duration-500 ease-out`}
        />
      </svg>
      {showPercentage && (
        <span
          className="absolute text-xs font-medium text-gray-700"
          style={{ fontSize: size * 0.22 }}
        >
          {Math.round(normalizedProgress)}%
        </span>
      )}
    </div>
  );
}
