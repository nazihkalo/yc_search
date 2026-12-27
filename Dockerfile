FROM node:20-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
  python3 \
  python3-venv \
  python3-pip \
  ca-certificates \
  tini \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY requirements-crawl4ai.txt ./
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --upgrade pip \
  && /opt/venv/bin/pip install -r requirements-crawl4ai.txt \
  && /opt/venv/bin/python -m crawl4ai.install \
  && /opt/venv/bin/python -m playwright install --with-deps chromium

COPY . .

# NEXT_PUBLIC_* values get inlined into statically prerendered pages (e.g. the
# landing page) during `next build`, so they must exist at build time. Railway
# only exposes service variables to Dockerfile builds via declared ARGs.
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=$NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY

ARG POSTHOG_PROJECT_KEY
ARG POSTHOG_HOST=https://us.i.posthog.com
ENV POSTHOG_PROJECT_KEY=$POSTHOG_PROJECT_KEY
ENV POSTHOG_HOST=$POSTHOG_HOST

RUN npm run build
# The stack-intelligence site is a second Next app sharing this image.
RUN npm run stack:build

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV CRAWL4AI_PYTHON_BIN=/opt/venv/bin/python
# numpy (imported by crawl4ai) otherwise starts one OpenBLAS thread per host
# CPU in every browser worker, which burns the container's PID budget.
ENV OPENBLAS_NUM_THREADS=1
ENV OMP_NUM_THREADS=1
# Some sites (webflow.com) send more than Node's 16 KB of response headers, and
# fetch then fails for every page of theirs.
ENV NODE_OPTIONS=--max-http-header-size=65536

EXPOSE 3000

# Node does not reap orphaned grandchildren. Without an init, every killed
# Chromium/Playwright process stays a zombie until the container hits its PID
# limit and new browsers cannot start. Railway runs a service's startCommand as
# PID 1 and bypasses ENTRYPOINT, so start commands set there must also
# begin with /usr/bin/tini -- (this ENTRYPOINT covers plain `docker run`).
ENTRYPOINT ["/usr/bin/tini", "--"]

# A service without its own start command picks one with START_SCRIPT (an npm
# script name), so one image serves the app, the stack site and its worker.
CMD ["sh", "-c", "if [ -n \"$START_SCRIPT\" ]; then exec npm run \"$START_SCRIPT\"; else npm run db:migrate && npm run start; fi"]
