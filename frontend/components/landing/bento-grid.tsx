"use client";

import React from "react";
import { cn } from "@/lib/utils";

export interface BentoGridProps {
  children: React.ReactNode;
  className?: string;
}

export const BentoGrid: React.FC<BentoGridProps> = ({
  children,
  className,
}) => {
  return (
    <div
      className={cn(
        "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6",
        className
      )}
    >
      {children}
    </div>
  );
};

export interface BentoCardProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  className?: string;
  /** Span configuration: "1x1" | "2x1" | "1x2" | "2x2" */
  span?: "1x1" | "2x1" | "1x2" | "2x2";
}

const spanClasses = {
  "1x1": "",
  "2x1": "md:col-span-2",
  "1x2": "md:row-span-2",
  "2x2": "md:col-span-2 md:row-span-2",
};

export const BentoCard: React.FC<BentoCardProps> = ({
  title,
  description,
  icon,
  className,
  span = "1x1",
}) => {
  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-xl border border-border bg-background p-6",
        "transition-all duration-200 hover:border-primary/30 hover:shadow-sm",
        spanClasses[span],
        className
      )}
    >
      {/* Content */}
      <div className="relative z-10">
        {icon && (
          <div className="inline-flex p-2.5 rounded-lg bg-primary/10 text-primary mb-4">
            {icon}
          </div>
        )}
        <h3 className="font-medium text-base mb-2 text-foreground">{title}</h3>
        <p className="text-sm text-muted-foreground leading-relaxed">
          {description}
        </p>
      </div>
    </div>
  );
};

export default BentoGrid;
