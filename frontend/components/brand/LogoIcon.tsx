"use client";

import React from "react";

export interface LogoIconProps {
  size?: number;
  className?: string;
}

export const LogoIcon: React.FC<LogoIconProps> = ({
  size = 40,
  className = ""
}) => {
  return (
    <img
      src="/smtpinfra-logo.svg"
      alt="SMTP INFRA"
      style={{ height: `${size}px`, width: "auto" }}
      className={className}
    />
  );
};

export default LogoIcon;
