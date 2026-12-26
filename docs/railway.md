# Railway configuration

`.railway/railway.ts` describes the whole Railway project: services, builders, start commands, cron schedules, replicas, domains, the database and its volume. No service reads `railway.json` any more.

Every service built from this repository uses the root `Dockerfile`, which Railway detects by its name and location. Do not rename or move it.

Services without a start command in the file (`scrape-worker`, `stack-site`, `stack-worker`, `pricing-worker`) set a `START_SCRIPT` variable, and the Dockerfile runs that npm script.

## Change a setting

Railway does not read the file on deploy, and merging a change does nothing by itself.

```bash
npm install                     # the file needs the `railway` package
railway config plan --verbose   # preview; changes nothing
railway config apply            # changes production
```

- **Read the plan first.** Stop if it lists anything to destroy that you did not mean to remove.
- **Keep every service in the file.** Leaving one out deletes it on apply, and that includes the database and its volume.
- **Dashboard edits are overwritten** by the next apply. Copy them into the file.
- **Variables are not managed here** (`variables: { managed: false }`). Set them in the dashboard. This repository is public, so never put a secret in the file.

`stack-site`, `stack-worker` and `pricing-worker` are not linked to the repository. Deploying new code to them still needs `railway up`.

## Known quirk: builder changes that never clear

`railway config plan` keeps listing five changes that set `build.builder` to `DOCKERFILE`, on `yc_search`, `sync-worker`, `scrape-worker`, `stack-site` and `stack-worker`. Applying them reports success, but Railway does not save the value (seen 2026-12-25 with CLI 5.90.8). They are harmless, because the Dockerfile is detected anyway. Do not run `apply` only to clear them: each run redeploys all five services.
