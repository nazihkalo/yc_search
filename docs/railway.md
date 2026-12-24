# Railway configuration

`.railway/railway.ts` describes the whole Railway project: services, builders, start commands, cron schedules, replicas, domains, the database and its volume. It replaces `railway.json`, which Railway stops reading on 2027-01-01.

Five services (`yc_search`, `sync-worker`, `scrape-worker`, `stack-site`, `stack-worker`) are set to Railway's default builder and use the Dockerfile only because the root `railway.json` says so. The new file sets the Dockerfile builder on the services themselves. Apply it before the deadline.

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

`stack-site` and `stack-worker` are not linked to the repository. Deploying new code to them still needs `railway up`.

## Finish the move from railway.json

1. Run `railway config plan --verbose`. Expect five changes, each setting `build.builder` to `DOCKERFILE`, and nothing to add or destroy.
2. Run `railway config apply`. The values match what `railway.json` already enforces, so builds should not change.
3. Run the plan again. It should report no changes.
4. Run `railway config migrate status`, and `railway config migrate cutover` if it still lists services.
5. In a separate pull request, delete `railway.json` and the `railway.<service>.json` files, which Railway never read. Check that the merge builds every service with the Dockerfile.

Do not delete `railway.json` before step 2: the five services would lose the setting that selects the Dockerfile.
