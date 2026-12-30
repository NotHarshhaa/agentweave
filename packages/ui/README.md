# UI

Components shared by the [dashboard](../../apps/dashboard) and the [website](../../apps/web).

- `src/run` shows a run: its transcript, details and timeline. `run-view.ts` builds what they show
  from the run's events.
- `src/components` and `src/hooks` are copied in by the [shadcn](https://ui.shadcn.com) and
  [AI Elements](https://elements.ai-sdk.dev) command-line tools, so avoid editing them. The exception
  is `logo.tsx`. Add more from this folder:

```bash
pnpm dlx shadcn@latest add dialog
pnpm dlx shadcn@latest add https://elements.ai-sdk.dev/api/registry/reasoning.json
```
