import { evaluate } from "./evaluate.js";

process.exitCode = await evaluate({ args: process.argv.slice(2), env: process.env });
