"use client";

import React, { useEffect, useRef, useState } from "react";

export interface AnimatedCounterProps {
  value: number | string;
  duration?: number;
  delay?: number;
  className?: string;
  prefix?: string;
  suffix?: string;
}

export const AnimatedCounter: React.FC<AnimatedCounterProps> = ({
  value,
  duration = 2000,
  delay = 0,
  className = "",
  prefix = "",
  suffix = "",
}) => {
  const [displayValue, setDisplayValue] = useState<string>("0");
  const [hasAnimated, setHasAnimated] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);

  // Parse value - handle strings like "10x", "$49", "99.9%"
  const numericValue = typeof value === "string"
    ? parseFloat(value.replace(/[^0-9.]/g, ""))
    : value;
  const isDecimal = String(value).includes(".");
  const decimalPlaces = isDecimal ? (String(value).split(".")[1]?.replace(/[^0-9]/g, "").length || 0) : 0;

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasAnimated) {
          setHasAnimated(true);

          setTimeout(() => {
            const startTime = performance.now();

            const animate = (currentTime: number) => {
              const elapsed = currentTime - startTime;
              const progress = Math.min(elapsed / duration, 1);

              // Easing function (ease-out cubic)
              const eased = 1 - Math.pow(1 - progress, 3);

              const current = eased * numericValue;

              if (isDecimal) {
                setDisplayValue(current.toFixed(decimalPlaces));
              } else {
                setDisplayValue(Math.floor(current).toString());
              }

              if (progress < 1) {
                requestAnimationFrame(animate);
              } else {
                // Ensure final value is exact
                setDisplayValue(
                  isDecimal
                    ? numericValue.toFixed(decimalPlaces)
                    : numericValue.toString()
                );
              }
            };

            requestAnimationFrame(animate);
          }, delay);
        }
      },
      { threshold: 0.1 }
    );

    if (ref.current) {
      observer.observe(ref.current);
    }

    return () => observer.disconnect();
  }, [numericValue, duration, delay, hasAnimated, isDecimal, decimalPlaces]);

  return (
    <span ref={ref} className={className}>
      {prefix}{displayValue}{suffix}
    </span>
  );
};

export default AnimatedCounter;
