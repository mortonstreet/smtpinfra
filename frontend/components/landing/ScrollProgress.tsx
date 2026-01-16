"use client";

import React, { useEffect, useState } from "react";

export interface ScrollProgressProps {
  className?: string;
  height?: number;
  color?: string;
}

export const ScrollProgress: React.FC<ScrollProgressProps> = ({
  className = "",
  height = 2,
}) => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const handleScroll = () => {
      const windowHeight = window.innerHeight;
      const documentHeight = document.documentElement.scrollHeight - windowHeight;
      const scrolled = window.scrollY;
      const newProgress = documentHeight > 0 ? (scrolled / documentHeight) * 100 : 0;
      setProgress(Math.min(100, Math.max(0, newProgress)));
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[100] ${className}`}
      style={{ height }}
    >
      <div
        className="h-full bg-primary transition-[width] duration-100 ease-out"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
};

export default ScrollProgress;
