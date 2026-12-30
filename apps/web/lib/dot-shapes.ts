/** What a shape gets to draw with. The middle is 0, 0 and the shorter side runs from -1 to 1. */
export interface Scene {
  context: CanvasRenderingContext2D;
  /** In seconds. */
  time: number;
  /** Where the pointer is, from -1 to 1. Zero while there is none. */
  look: { x: number; y: number };
  /** How far the canvas reaches from the middle. */
  reach: { x: number; y: number };
}
export type Shape = (scene: Scene) => void;

const TAU = Math.PI * 2;

function disc(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath();
  context.arc(x, y, radius, 0, TAU);
  context.fill();
}

/** A robot that looks at the pointer, and blinks. */
export const agent: Shape = ({ context, time, look }) => {
  const x = look.x * 0.07;
  const y = look.y * 0.06;
  context.lineWidth = 0.09;
  context.strokeRect(-0.62 + x, -0.42 + y, 1.24, 0.98);
  context.fillRect(-0.045 + x, -0.7 + y, 0.09, 0.28);
  disc(context, x, -0.76 + y, 0.11);
  context.fillRect(-0.82 + x, -0.1 + y, 0.12, 0.34);
  context.fillRect(0.7 + x, -0.1 + y, 0.12, 0.34);
  const open = time % 4 > 3.85 ? 0.15 : 1;
  for (const side of [-0.28, 0.28]) {
    const height = 0.28 * open;
    context.fillRect(side - 0.11 + look.x * 0.2, -0.06 - height / 2 + look.y * 0.14, 0.22, height);
  }
  context.lineWidth = 0.08;
  context.beginPath();
  context.arc(look.x * 0.12, 0.08 + look.y * 0.08, 0.3, 0.2 * Math.PI, 0.8 * Math.PI);
  context.stroke();
};

const layers = [3, 5, 5, 2].map((count, column) =>
  Array.from({ length: count }, (_, row) => ({
    x: -0.84 + column * 0.56,
    y: (row - (count - 1) / 2) * 0.38,
  })),
);

/** A neural network, with signals on their way through it. */
const model: Shape = ({ context, time }) => {
  context.lineWidth = 0.025;
  layers.slice(1).forEach((layer, column) => {
    for (const from of layers[column]!) {
      for (const to of layer) {
        context.globalAlpha = 0.3;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
      }
    }
  });
  const front = (time * 0.7) % 1.4;
  layers.forEach((layer, column) => {
    for (const { x, y } of layer) {
      const near = Math.max(0, 1 - Math.abs(front - column / 3) * 4);
      context.globalAlpha = 0.65 + near * 0.35;
      disc(context, x, y, 0.09 + near * 0.05);
    }
  });
};

/** A gear that turns. */
export const tools: Shape = ({ context, time }) => {
  context.rotate(time * 0.35);
  context.lineWidth = 0.26;
  context.beginPath();
  context.arc(0, 0, 0.5, 0, TAU);
  context.stroke();
  for (let tooth = 0; tooth < 8; tooth++) {
    context.rotate(TAU / 8);
    context.fillRect(-0.12, -0.86, 0.24, 0.26);
  }
};

/** A stack of disks, written to one after another. */
export const memory: Shape = ({ context, time }) => {
  const [width, tilt, height] = [0.74, 0.2, 0.3];
  const writing = Math.floor(time * 1.2) % 3;
  // From the bottom up, so that each disk covers the one below it.
  for (let level = 2; level >= 0; level--) {
    const y = -0.56 + level * 0.44;
    const outline = (grow: number) => {
      context.beginPath();
      context.ellipse(0, y, width + grow, tilt + grow, 0, Math.PI, TAU);
      context.ellipse(0, y + height, width + grow, tilt + grow, 0, 0, Math.PI);
      context.closePath();
      context.fill();
    };
    context.globalAlpha = 1;
    context.globalCompositeOperation = "destination-out";
    outline(0.06);
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = level === writing ? 1 : 0.5;
    outline(0);
    // The gap that sets the lid apart from the side.
    context.globalAlpha = 1;
    context.globalCompositeOperation = "destination-out";
    context.lineWidth = 0.05;
    context.beginPath();
    context.ellipse(0, y + 0.02, width, tilt, 0, 0, Math.PI);
    context.stroke();
    context.globalCompositeOperation = "source-over";
  }
};

/** Agents that hand their answers on to others. */
export const network: Shape = ({ context, time }) => {
  const levels = [[0], [-0.62, 0, 0.62], [0]].map((ys, column) =>
    ys.map((y) => ({ x: (column - 1) * 0.92, y })),
  );
  const way = (time * 0.45) % 1;
  context.lineWidth = 0.03;
  levels.slice(1).forEach((level, column) => {
    for (const from of levels[column]!) {
      for (const to of level) {
        context.globalAlpha = 0.45;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
        const part = way * 2 - column;
        context.globalAlpha = 1;
        if (part > 0 && part < 1) {
          disc(context, from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part, 0.07);
        }
      }
    }
  });
  context.globalAlpha = 1;
  for (const { x, y } of levels.flat()) context.fillRect(x - 0.2, y - 0.2, 0.4, 0.4);
};

/** A circle that never stops, around a play button. */
export const loop: Shape = ({ context, time }) => {
  context.beginPath();
  context.moveTo(-0.2, -0.32);
  context.lineTo(0.36, 0);
  context.lineTo(-0.2, 0.32);
  context.fill();
  context.lineWidth = 0.14;
  context.rotate(time * 0.8);
  for (const half of [0, Math.PI]) {
    context.beginPath();
    context.arc(0, 0, 0.74, half + 0.35, half + Math.PI - 0.2);
    context.stroke();
    context.save();
    context.rotate(half + 0.35);
    context.beginPath();
    context.moveTo(0.5, 0.04);
    context.lineTo(0.98, 0.04);
    context.lineTo(0.74, -0.28);
    context.fill();
    context.restore();
  }
};

/** Two bars of a pause sign that become a check mark, once somebody has said yes. */
export const gate: Shape = ({ context, time }) => {
  context.lineWidth = 0.1;
  context.strokeRect(-0.8, -0.8, 1.6, 1.6);
  if (time % 5 < 2.5) {
    context.fillRect(-0.36, -0.42, 0.24, 0.84);
    context.fillRect(0.12, -0.42, 0.24, 0.84);
    return;
  }
  context.lineWidth = 0.2;
  context.beginPath();
  context.moveTo(-0.45, 0.02);
  context.lineTo(-0.12, 0.36);
  context.lineTo(0.48, -0.34);
  context.stroke();
};

/** Tests that pass, one after another. */
export const checklist: Shape = ({ context, time }) => {
  const passed = Math.floor(time * 1.1) % 5;
  [-0.62, 0, 0.62].forEach((y, row) => {
    context.globalAlpha = 1;
    context.lineWidth = 0.12;
    if (row < passed || time === 0) {
      context.beginPath();
      context.moveTo(-0.94, y);
      context.lineTo(-0.76, y + 0.16);
      context.lineTo(-0.46, y - 0.18);
      context.stroke();
    } else {
      context.lineWidth = 0.07;
      context.strokeRect(-0.88, y - 0.15, 0.32, 0.32);
      context.globalAlpha = 0.45;
    }
    context.fillRect(-0.2, y - 0.1, [1.15, 0.8, 1][row]!, 0.2);
  });
};

/** A heartbeat that runs across the whole width. */
export const pulse: Shape = ({ context, time, reach }) => {
  const beat = (x: number) => {
    const at = ((((x + 0.9) % 1.8) + 1.8) % 1.8) - 0.9;
    if (Math.abs(at) > 0.36) return 0;
    if (at < -0.18) return -(at + 0.36) * 1.6;
    if (at < 0) return -0.29 - (at + 0.18) * 2.9;
    if (at < 0.18) return -0.81 + at * 8;
    return 0.63 - (at - 0.18) * 3.5;
  };
  context.lineWidth = 0.12;
  context.lineJoin = "round";
  context.beginPath();
  for (let x = -reach.x; x <= reach.x; x += 0.02) context.lineTo(x, beat(x - time * 0.5));
  context.stroke();
};

/** A shield with a keyhole. */
export const shield: Shape = ({ context, time }) => {
  context.beginPath();
  context.moveTo(0, -0.92);
  context.lineTo(0.74, -0.62);
  context.lineTo(0.74, 0);
  context.quadraticCurveTo(0.7, 0.62, 0, 0.94);
  context.quadraticCurveTo(-0.7, 0.62, -0.74, 0);
  context.lineTo(-0.74, -0.62);
  context.closePath();
  context.globalAlpha = 0.72 + Math.sin(time * 2) * 0.12;
  context.fill();
  context.globalAlpha = 1;
  context.lineWidth = 0.1;
  context.stroke();
  context.globalCompositeOperation = "destination-out";
  disc(context, 0, -0.14, 0.2);
  context.fillRect(-0.08, -0.1, 0.16, 0.5);
  context.globalCompositeOperation = "source-over";
};

/** A rack of servers with lights that blink. */
export const servers: Shape = ({ context, time }) => {
  [-0.6, 0, 0.6].forEach((y, row) => {
    context.lineWidth = 0.09;
    context.strokeRect(-0.9, y - 0.22, 1.8, 0.44);
    context.fillRect(-0.68, y - 0.05, 0.7, 0.1);
    [0.38, 0.64].forEach((x, light) => {
      context.globalAlpha = (Math.floor(time * 2) + row + light) % 3 === 0 ? 0.35 : 1;
      disc(context, x, y, 0.08);
    });
    context.globalAlpha = 1;
  });
};

/** The logo. The pieces are the same as in the logo of @agentweave/ui. */
const weave: Shape = ({ context, time }) => {
  context.rotate(Math.PI / 4 + Math.sin(time * 0.5) * 0.12);
  context.scale(1 / 50, 1 / 50);
  for (const [x, y, width, height] of [
    [-25, -40, 18, 42],
    [-25, 30, 18, 10],
    [7, -40, 18, 10],
    [7, -2, 18, 42],
    [-40, -25, 10, 18],
    [-2, -25, 42, 18],
    [-40, 7, 42, 18],
    [30, 7, 10, 18],
  ] as const) {
    context.fillRect(x, y, width, height);
  }
};

/** Rings that spread from the middle, like something that is being streamed. */
export const waves: Shape = ({ context, time, reach }) => {
  const far = Math.hypot(reach.x, reach.y);
  context.lineWidth = 0.09;
  for (let ring = 0; ring < 5; ring++) {
    const way = (ring / 5 + time * 0.08) % 1;
    context.globalAlpha = 1 - way;
    context.beginPath();
    context.arc(0, 0, 0.3 + way * far, 0, TAU);
    context.stroke();
  }
};

/** Large text that fills the width. */
export const word =
  (text: string): Shape =>
  ({ context, reach }) => {
    // Measured large, because browsers round the metrics.
    context.font = "700 100px Inter, Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    const {
      width,
      actualBoundingBoxAscent: up,
      actualBoundingBoxDescent: down,
    } = context.measureText(text);
    const size = Math.min((reach.x * 1.94) / width, (reach.y * 1.8) / (up + down));
    context.scale(size, size);
    context.fillText(text, 0, (up - down) / 2);
  };

export const shapes: { id: string; label: string; text: string; draw: Shape }[] = [
  { id: "agent", label: "Agent", text: "Give it instructions and a goal.", draw: agent },
  { id: "model", label: "Model", text: "Gemini, OpenAI, Anthropic or your own.", draw: model },
  { id: "tools", label: "Tools", text: "Typed functions and MCP servers.", draw: tools },
  { id: "memory", label: "Memory", text: "Texts it finds again by meaning.", draw: memory },
  { id: "weave", label: "Weave", text: "All of it, working together.", draw: weave },
];
