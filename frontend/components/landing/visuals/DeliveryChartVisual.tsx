"use client";

import React, { useEffect, useState } from "react";

export const DeliveryChartVisual: React.FC = () => {
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setAnimate(true), 200);
    return () => clearTimeout(timer);
  }, []);

  // Sample data points for a line chart
  const dataPoints = [20, 35, 45, 40, 55, 70, 65, 80, 85, 90, 88, 95];
  const maxValue = 100;
  const width = 200;
  const height = 80;

  const points = dataPoints.map((value, index) => ({
    x: (index / (dataPoints.length - 1)) * width,
    y: height - (value / maxValue) * height,
  }));

  const pathD = points
    .map((point, i) => `${i === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");

  const areaD = `${pathD} L ${width} ${height} L 0 ${height} Z`;

  return (
    <div className="absolute inset-0 flex items-end justify-center p-6">
      <svg
        width={width}
        height={height + 20}
        viewBox={`0 0 ${width} ${height + 20}`}
        className="overflow-visible"
      >
        {/* Area fill */}
        <path
          d={areaD}
          className="fill-primary/10 transition-all duration-1000"
          style={{
            opacity: animate ? 1 : 0,
          }}
        />
        {/* Line */}
        <path
          d={pathD}
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-primary transition-all duration-1000"
          style={{
            strokeDasharray: 500,
            strokeDashoffset: animate ? 0 : 500,
          }}
        />
        {/* Dots */}
        {points.map((point, i) => (
          <circle
            key={i}
            cx={point.x}
            cy={point.y}
            r="3"
            className="fill-primary transition-all duration-300"
            style={{
              opacity: animate ? 1 : 0,
              transitionDelay: `${i * 50 + 500}ms`,
            }}
          />
        ))}
      </svg>
    </div>
  );
};

export default DeliveryChartVisual;
