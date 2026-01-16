"use client";

import React, { useEffect, useState } from "react";

export const WarmupProgressVisual: React.FC = () => {
  const [activeIndex, setActiveIndex] = useState(-1);
  const totalDots = 14;
  const filledDots = 9;

  useEffect(() => {
    let current = -1;
    const interval = setInterval(() => {
      current++;
      if (current <= filledDots) {
        setActiveIndex(current);
      } else {
        clearInterval(interval);
      }
    }, 150);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="flex flex-wrap gap-2 justify-center max-w-[160px]">
        {Array.from({ length: totalDots }).map((_, i) => (
          <div
            key={i}
            className={`w-4 h-4 rounded-full transition-all duration-300 ${
              i <= activeIndex
                ? "bg-primary scale-100"
                : "bg-muted/30 scale-75"
            }`}
            style={{
              transitionDelay: `${i * 50}ms`,
            }}
          />
        ))}
      </div>
    </div>
  );
};

export default WarmupProgressVisual;
