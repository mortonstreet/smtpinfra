"use client";

import React, { useEffect, useState } from "react";
import { Mail } from "lucide-react";

export const CampaignSendVisual: React.FC = () => {
  const [emails, setEmails] = useState<{ id: number; x: number; opacity: number }[]>([]);
  const [counter, setCounter] = useState(0);

  useEffect(() => {
    let id = 0;
    const interval = setInterval(() => {
      id++;
      const newEmail = {
        id,
        x: 0,
        opacity: 1,
      };
      setEmails((prev) => [...prev.slice(-5), newEmail]);
      setCounter((c) => c + 1);
    }, 400);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const moveInterval = setInterval(() => {
      setEmails((prev) =>
        prev.map((email) => ({
          ...email,
          x: email.x + 20,
          opacity: Math.max(0, 1 - email.x / 100),
        }))
      );
    }, 50);

    return () => clearInterval(moveInterval);
  }, []);

  return (
    <div className="absolute inset-0 flex items-center overflow-hidden">
      <div className="relative w-full h-full">
        {/* Origin point */}
        <div className="absolute left-8 top-1/2 -translate-y-1/2 p-2 rounded-lg bg-primary/20">
          <Mail className="w-5 h-5 text-primary" />
        </div>

        {/* Flying emails */}
        {emails.map((email) => (
          <div
            key={email.id}
            className="absolute left-12 top-1/2 -translate-y-1/2 transition-none"
            style={{
              transform: `translateX(${email.x}px) translateY(-50%)`,
              opacity: email.opacity,
            }}
          >
            <Mail className="w-4 h-4 text-primary" />
          </div>
        ))}

        {/* Counter */}
        <div className="absolute right-8 top-1/2 -translate-y-1/2 text-right">
          <div className="text-2xl font-bold text-foreground tabular-nums">
            {counter.toLocaleString()}
          </div>
          <div className="text-[10px] text-muted-foreground">sent</div>
        </div>
      </div>
    </div>
  );
};

export default CampaignSendVisual;
