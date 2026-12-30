# Dashboard

Starts agents, shows their steps and tool calls as they happen, and lists past runs. It uses the
[HTTP API](../api), which needs the [worker](../worker) to run anything.

```bash
pnpm worker                        # In one terminal
pnpm api                           # In another
pnpm api-key create "Dashboard"    # Set the key as AGENTWEAVE_API_KEY in .env
pnpm dashboard                     # Then open http://localhost:3001
```

To work on the dashboard itself, use `pnpm --filter @agentweave/dashboard dev`.

## Settings

| Variable                     | Purpose                                                             |
| ---------------------------- | ------------------------------------------------------------------- |
| `AGENTWEAVE_API_KEY`         | The key it uses for the API                                         |
| `AGENTWEAVE_API_URL`         | Where the API is. `http://127.0.0.1:3000` by default                |
| `AGENTWEAVE_DASHBOARD_HOSTS` | Other host names it may be opened under, separated by commas        |

## Security

**The dashboard has no login. Anyone who can open it can start agents and read every run.** It listens
only on `127.0.0.1`, and refuses other host names and requests from other sites. To share it, put a
proxy that signs people in and adds HTTPS in front of it, and add its name to
`AGENTWEAVE_DASHBOARD_HOSTS`. The proxy must pass on the original `Host` header.

The API key stays on the server. The browser only talks to the dashboard.

## Components

It is built with Next.js, [shadcn/ui](https://ui.shadcn.com) and Vercel's
[AI Elements](https://elements.ai-sdk.dev). `components/ui`, `components/ai-elements` and `hooks` are
copied in by their command-line tools, so avoid editing them. Add more from this folder:

```bash
pnpm dlx shadcn@latest add dialog
pnpm dlx shadcn@latest add https://elements.ai-sdk.dev/api/registry/reasoning.json
```
