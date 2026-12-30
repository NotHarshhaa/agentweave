import { ImageResponse } from "next/og";

export const dynamic = "force-static";
export const alt = "AgentWeave: build and run AI agents in TypeScript";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: 96,
        background: "#000",
        color: "#fff",
      }}
    >
      <svg width="112" height="112" viewBox="0 0 160 160">
        <rect width="160" height="160" rx="32" fill="#fff" />
        <path
          transform="translate(80 80) rotate(45)"
          d="M-25 -40h18v42h-18zM-25 30h18v10h-18zM7 -40h18v10h-18zM7 -2h18v42h-18zM-40 -25h10v18h-10zM-2 -25h42v18h-42zM-40 7h42v18h-42zM30 7h10v18h-10z"
          fill="#000"
        />
      </svg>
      <div style={{ fontSize: 92, fontWeight: 700, letterSpacing: -4, marginTop: 48 }}>
        AgentWeave
      </div>
      <div style={{ fontSize: 42, color: "#a1a1a1", marginTop: 12 }}>
        Build and run AI agents in TypeScript
      </div>
    </div>,
    size,
  );
}
