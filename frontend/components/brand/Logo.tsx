"use client";

import React from "react";
import LogoFull from "./LogoFull";

export interface LogoProps {
  /** Height of the wordmark in pixels */
  height?: number;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  height = 40,
  className = "",
}) => {
  return (
    <div className={className}>
      <LogoFull height={height} />
    </div>
  );
};

export default Logo;
