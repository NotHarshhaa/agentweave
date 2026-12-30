# Dashboard

Builds and runs agents and workflows, shows their steps and tool calls as they happen, and asks people
to approve tool calls. It uses the [HTTP API](../api), which needs the [worker](../worker) to run anything.

```bash
pnpm worker               # In one terminal
pnpm api                  # In another
pnpm dashboard            # In a third, on http://localhost:3001
pnpm user invite admin    # Prints a link with which you create your account
```

To work on the dashboard itself, use `pnpm --filter @agentweave/dashboard dev`.

## Settings

| Variable                     | Purpose                                                             |
| ---------------------------- | ------------------------------------------------------------------- |
| `AGENTWEAVE_API_URL`         | Where the API is. `http://127.0.0.1:3000` by default                |
| `AGENTWEAVE_DASHBOARD_HOSTS` | Other host names it may be opened under, separated by commas        |
| `AGENTWEAVE_DASHBOARD_URL`   | Used by `pnpm user` for its links. `http://localhost:3001` by default |

## Accounts

People join with a link that works once, for 7 days. Admins create links on the Organization page. AgentWeave
sends no email, so they pass the links on themselves, also when somebody forgot their password.

| Role   | May                                                                                  |
| ------ | ------------------------------------------------------------------------------------ |
| Member of an organization | In all its projects: build, run and test agents and workflows, edit memories, decide about tool calls, and **see every run and conversation** |
| Admin of an organization | Also manage its projects, members, API keys and budgets, and read its audit log |
| Admin of the installation | Also manage all organizations and users, model prices and MCP servers. These are made on the Users page |

If you can use several projects, choose one at the top of the sidebar. Everything but the admin pages shows
that project only.

On the server, `pnpm user reset <email>` prints a link for a new password, in case no admin can sign in.

## Security

It listens only on `127.0.0.1`, and refuses other host names and requests from other sites. To share it,
put a proxy that adds HTTPS in front of it, and add its name to `AGENTWEAVE_DASHBOARD_HOSTS`. The proxy
must pass on the original `Host` header, and set `X-Forwarded-Proto: https`, so that browsers only send
the session cookie over HTTPS.

The browser only talks to the dashboard. The session is in a cookie that scripts on the page cannot read.

## Components

It is built with Next.js, [shadcn/ui](https://ui.shadcn.com) and Vercel's
[AI Elements](https://elements.ai-sdk.dev). The components live in [`packages/ui`](../../packages/ui), which the website shares. Its README says how to add more.
