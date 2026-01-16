"use client";

import React, { useEffect, useState } from "react";
import { Check } from "lucide-react";

export const DomainDNSVisual: React.FC = () => {
  const [checkedItems, setCheckedItems] = useState<number[]>([]);

  const items = [
    { label: "SPF", delay: 200 },
    { label: "DKIM", delay: 400 },
    { label: "DMARC", delay: 600 },
  ];

  useEffect(() => {
    items.forEach((item, index) => {
      setTimeout(() => {
        setCheckedItems((prev) => [...prev, index]);
      }, item.delay);
    });
  }, []);

  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="space-y-3">
        {items.map((item, index) => (
          <div
            key={index}
            className="flex items-center gap-3 transition-all duration-300"
            style={{
              opacity: checkedItems.includes(index) ? 1 : 0.4,
              transform: checkedItems.includes(index)
                ? "translateX(0)"
                : "translateX(-10px)",
            }}
          >
            <div
              className={`w-5 h-5 rounded-full flex items-center justify-center transition-all duration-300 ${
                checkedItems.includes(index)
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted/30"
              }`}
            >
              {checkedItems.includes(index) && <Check className="w-3 h-3" />}
            </div>
            <span className="text-sm font-medium text-foreground">
              {item.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default DomainDNSVisual;
