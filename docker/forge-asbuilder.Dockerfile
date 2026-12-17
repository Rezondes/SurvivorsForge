# forge-asbuilder: the ASBuilder build planner (Next.js) under /asbuilder, in its own Postgres schema.
# Build from the repository root: docker build -f docker/forge-asbuilder.Dockerfile .

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY asbuilder/package.json asbuilder/package-lock.json ./
RUN npm ci
COPY asbuilder/ ./
# NEXT_PUBLIC_* values are baked into the browser bundle at build time, not read from .env at run time.
# The old site's transfer page; empty turns profile transfer off. Turnstile stays off without a site key.
ARG NEXT_PUBLIC_TRANSFER_ORIGIN=https://asbuilds.app
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=
ENV NEXT_PUBLIC_TRANSFER_ORIGIN=$NEXT_PUBLIC_TRANSFER_ORIGIN \
    NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY \
    NEXT_TELEMETRY_DISABLED=1
RUN npm run build \
 && cp -r public .next/standalone/ \
 && cp -r .next/static .next/standalone/.next/ \
 && cp -r db scripts/schema.mjs .next/standalone/

FROM gcr.io/distroless/nodejs22-debian12:nonroot
WORKDIR /app
COPY --from=build /app/.next/standalone ./
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
USER nonroot:nonroot
EXPOSE 3000
# Applies db/schema.sql (idempotent: IF NOT EXISTS only) to the asbuilder schema, then serves.
CMD ["schema.mjs"]
