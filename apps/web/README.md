# Website

The public site. It is a set of static files: it has no server, database or keys, and its demo replays
recorded runs.

```bash
pnpm --filter @agentweave/web dev      # http://localhost:3002
pnpm --filter @agentweave/web build    # Writes the site to out/
```

## Deploying to Vercel

Import the repository and set the root directory to `apps/web`. It needs no environment variables.

## Recordings

The demo shows the files in `recordings`, which are the stored events of real runs. To add one, run an
agent in the dashboard, then copy the run's id:

```bash
pnpm --filter @agentweave/web record <run-id> <name>
```

Add it to `lib/recordings.ts`. **Recordings are public**, so read the file before you commit it.

The player slows runs down and shortens long waits, and says so on the page. Durations shown are the
real ones.
