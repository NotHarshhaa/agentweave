"use client";

import { useEffect, useState } from "react";
import { formatAgo } from "@agentweave/ui/run/format";

export function TimeAgo({ date }: { date: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time dateTime={date} title={date} suppressHydrationWarning>
      {formatAgo(date, now)}
    </time>
  );
}
