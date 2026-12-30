import type { SVGProps } from "react";

export function Logo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg data-slot="logo" viewBox="0 0 160 160" aria-hidden="true" {...props}>
      <rect width="160" height="160" rx="32" className="fill-foreground" />
      <path
        transform="translate(80 80) rotate(45)"
        d="M-25 -40h18v42h-18zM-25 30h18v10h-18zM7 -40h18v10h-18zM7 -2h18v42h-18zM-40 -25h10v18h-10zM-2 -25h42v18h-42zM-40 7h42v18h-42zM30 7h10v18h-10z"
        className="fill-background"
      />
    </svg>
  );
}
