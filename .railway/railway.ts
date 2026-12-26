// The Railway project, as code. Railway does not read this file on deploy: a change here
// reaches production only through `railway config plan`, then `railway config apply`.
// Every service must stay listed. Applying a file that omits one deletes it.
// Variables are not managed here, so no secret belongs in this file.
// See docs/railway.md.
import { defineRailway, fn, github, image, project, service, volume } from "railway/iac";

export default defineRailway(() => {
  const repo = github("nazihkalo/yc_search", { branch: "main", checkSuites: false });

  const pgvectorVolume = volume("pgvector-volume", { alerts: { usage: { "100": {}, "80": {}, "95": {} } }, allowOnlineResize: true, region: "us-west2", sizeMB: 20000 });
  const web = service("yc_search", {
    source: repo,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    start: "npm run start",
    preDeploy: "npm run db:migrate",
    replicas: { "us-west2": 1 },
    domains: ["ycsearch.com"],
    networking: { privateNetworkEndpoint: "ycsearch" },
  });
  const stackWorker = service("stack-worker", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    replicas: { "us-west2": 1 },
  });
  const pricingWorker = service("pricing-worker", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    replicas: { "us-west2": 1 },
  });
  const stackSite = service("stack-site", {
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    replicas: { "us-west2": 1 },
    domains: ["whatcompaniesuse.com", "www.whatcompaniesuse.com"],
  });
  const companyDiscovery = service("company-discovery", {
    source: repo,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
    start: "/usr/bin/tini -- npm run discover:companies -- --pages=30 --searches=8 --lookback=4 --profiles=5 --browser",
    replicas: { "us-west2": 1 },
    deploy: { cronSchedule: "0 5 * * *", restartPolicyType: "NEVER" },
  });
  const vendorWorker = service("vendor-worker", {
    source: repo,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["lib/**", "db/**", "scripts/**", "Dockerfile", "package.json", "package-lock.json", "requirements-crawl4ai.txt"] },
    start: "/usr/bin/tini -- node_modules/.bin/tsx scripts/vendor-worker.ts --continuous --limit=25",
    replicas: { "us-west2": 2 },
    deploy: { drainingSeconds: 210, overlapSeconds: 0 },
  });
  const syncWorker = service("sync-worker", {
    source: repo,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    start: "npm run sync:all",
    replicas: { "us-west2": 1 },
    deploy: { cronSchedule: "0 0 * * *", restartPolicyType: "NEVER" },
  });
  const pgvector = service("pgvector", {
    source: image("pgvector/pgvector:1.0.0-pg18-trixie"),
    build: { builder: "RAILPACK" },
    start: "/bin/sh -c \"unset PGPORT; docker-entrypoint.sh postgres --port=5432\"",
    replicas: { "us-west2": 1 },
    networking: { tcpProxies: { "5432": {} } },
    volumeMounts: { "/var/lib/postgresql": { ...pgvectorVolume, backupSchedules: ["DAILY"] } },
  });
  const scrapeWorker = service("scrape-worker", {
    source: repo,
    build: { buildEnvironment: "V3", builder: "DOCKERFILE" },
    replicas: { "us-west2": 1 },
  });
  const checkSyncRuns = fn("check-sync-runs", {
    codeFile: "functions/check-sync-runs.ts",
    source: image("ghcr.io/railwayapp/function-bun:1.4.4"),
    build: { builder: "RAILPACK" },
    replicas: { "us-west2": 1 },
  });

  return project("yc_search", {
    variables: { managed: false },
    resources: [web, stackWorker, pricingWorker, stackSite, companyDiscovery, vendorWorker, syncWorker, pgvector, scrapeWorker, checkSyncRuns, pgvectorVolume],
  });
});
