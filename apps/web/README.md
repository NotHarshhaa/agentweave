# Website

The public site. It is a set of static files: it has no server, database or keys, and its demo replays
recorded runs.

```bash
pnpm --filter @agentweave/web dev      # http://localhost:3002
pnpm --filter @agentweave/web build    # Writes the site to out/
```

## Deploying to Vercel

Import the repository and set the root directory to `apps/web`. It needs no environment variables.

## Interactive sections

The dotted drawings in the hero and the footer are in `lib/dot-shapes.ts`. Each is a function that
draws on a small canvas, on which every pixel becomes a dot. The crash and workflow sections are
simulations, not recordings, and the page says so. Their rules are in `lib/crash-simulation.ts` and
`lib/workflow-patterns.ts`.

## Images of the repository's README

`scripts/readme-images.mjs` draws the banners and the architecture in [`assets`](../../assets), in the
look of this website. Change the script instead of the images, then run it with a folder that has the
[Inter](https://github.com/rsms/inter/releases) fonts it names:

```bash
node scripts/readme-images.mjs <folder>
```

It stops if the connections in the architecture differ from those of the map on the website.

## Screenshots of the dashboard

They are in `public/screenshots`, and the repository's README shows them too. `lib/screenshots.ts` has
their texts. After a change to the dashboard, take them again from the root of the repository:

```bash
npx turbo run build --filter=@agentweave/api --filter=@agentweave/dashboard
node apps/dashboard/scripts/screenshots.mjs
```

This needs Google Chrome, but no database, keys or models: `apps/api/scripts/demo.mjs` invents a shop
in a database in memory.

## Recordings

The demo shows the files in `recordings`, which are the stored events of real runs. To add one, run an
agent in the dashboard, then copy the run's id:

```bash
pnpm --filter @agentweave/web record <run-id> <name>
```

Add it to `lib/recordings.ts`. **Recordings are public**, so read the file before you commit it.

The player slows runs down and shortens long waits, and says so on the page. Durations shown are the
real ones.
