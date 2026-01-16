"use client";

import React, { useState } from "react";

export const ServerHealthVisual: React.FC = () => {
  // Initialize directly to true - animation starts immediately on mount
  const [animate] = useState(true);

  const bars = [
    { label: "CPU", value: 45, delay: 0 },
    { label: "RAM", value: 62, delay: 100 },
    { label: "Disk", value: 28, delay: 200 },
    { label: "Queue", value: 15, delay: 300 },
  ];

  return (
    <div className="absolute inset-0 flex items-end justify-center p-8 gap-4">
      {bars.map((bar, i) => (
        <div key={i} className="flex flex-col items-center gap-2">
          <div className="h-32 w-8 bg-muted/30 rounded-full overflow-hidden flex flex-col-reverse">
            <div
              className="w-full bg-gradient-to-t from-primary to-primary/60 rounded-full transition-all duration-1000 ease-out"
              style={{
                height: animate ? `${bar.value}%` : "0%",
                transitionDelay: `${bar.delay}ms`,
              }}
            />
          </div>
          <span className="text-[10px] text-muted-foreground font-medium">
            {bar.label}
          </span>
        </div>
      ))}
    </div>
  );
};

export default ServerHealthVisual;
