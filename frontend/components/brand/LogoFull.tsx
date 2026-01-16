"use client";

import React from "react";

export interface LogoFullProps {
  className?: string;
  height?: number;
}

export const LogoFull: React.FC<LogoFullProps> = ({
  className = "",
  height = 40
}) => {
  return (
    <img
      src="/smtpinfra-wordmark.svg"
      alt="SMTP INFRA"
      style={{ height: `${height}px`, width: "auto" }}
      className={className}
    />
  );
};

export default LogoFull;
