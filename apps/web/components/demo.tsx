"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

function Placeholder() {
  return (
    <div className="flex h-[42rem] items-center justify-center rounded-xl border text-muted-foreground text-sm">
      Loading the demo…
    </div>
  );
}

const DemoPlayer = dynamic(() => import("./demo-player").then((module) => module.DemoPlayer), {
  ssr: false,
  loading: Placeholder,
});

/** The parts that show Markdown and code are large, so they load only when the demo is near. */
export function Demo() {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!place.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        observer.disconnect();
        setNear(true);
      },
      { rootMargin: "400px" },
    );
    observer.observe(place.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={place}>{near ? <DemoPlayer /> : <Placeholder />}</div>;
}
