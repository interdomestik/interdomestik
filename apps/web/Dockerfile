
FROM node:24-alpine AS base

# Allow build-time override of public Supabase env (critical for Docker networking
# and browser-side client initialization).
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG INTERDOMESTIK_DEPLOY_ENV
ARG SUPABASE_PRODUCTION_PROJECT_REF
ARG COMMIT_SHA
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV INTERDOMESTIK_DEPLOY_ENV=$INTERDOMESTIK_DEPLOY_ENV
ENV SUPABASE_PRODUCTION_PROJECT_REF=$SUPABASE_PRODUCTION_PROJECT_REF
ENV COMMIT_SHA=$COMMIT_SHA


FROM base AS builder
# Check https://github.com/nodejs/docker-node/tree/b4117f9333da4138b03a546ec926ef50a31506c3#nodealpine to understand why libc6-compat might be needed.
RUN apk add --no-cache libc6-compat
WORKDIR /app

# Enable corepack for pnpm
RUN corepack enable && corepack prepare pnpm@10.28.2 --activate

# Copy text files first
COPY . .

# Install dependencies (frozen-lockfile is safer)
RUN pnpm install --frozen-lockfile

# Build the project
# This assumes the build command in package.json runs turbo build
ENV NEXT_TELEMETRY_DISABLED=1
# Skip linting during build to speed up
ENV NEXT_IGNORE_ESLINT=1
ENV INTERDOMESTIK_BUILDING=1
ENV NEXT_BUILD_CPUS=1
ENV NEXT_WEBPACK_MEMORY_OPTIMIZATIONS=1
ENV NODE_OPTIONS="--max-old-space-size=4096"

ARG RELEASE_PREPARATION=0
ARG RELEASE_ORIGIN
ARG CSP_NONCE_MODE
ARG NEXT_PUBLIC_PADDLE_CLIENT_TOKEN
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_GTM_ID
ARG NEXT_PUBLIC_META_PIXEL_ID

RUN export DATABASE_URL="postgres://p:p@127.0.0.1:54322/postgres" \
    DATABASE_URL_RLS="postgres://p:p@127.0.0.1:54322/postgres"; \
  case "$RELEASE_PREPARATION" in \
    0) unset CSP_NONCE_MODE NEXT_PUBLIC_PADDLE_CLIENT_TOKEN NEXT_PUBLIC_POSTHOG_KEY \
         NEXT_PUBLIC_SENTRY_DSN NEXT_PUBLIC_VAPID_PUBLIC_KEY NEXT_PUBLIC_GTM_ID NEXT_PUBLIC_META_PIXEL_ID; \
       pnpm --filter @interdomestik/web build ;; \
    1) test -n "$RELEASE_ORIGIN" && \
       env -u SENTRY_ORG -u SENTRY_PROJECT -u SENTRY_AUTH_TOKEN -u SENTRY_VALIDATE_SOURCEMAPS \
         RELEASE_PREPARATION_BUILD=docker CSP_NONCE_MODE="${CSP_NONCE_MODE:-off}" \
         NEXT_PUBLIC_APP_URL="$RELEASE_ORIGIN" pnpm --filter @interdomestik/web build ;; \
    *) exit 1 ;; \
  esac


FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Set correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
# We need to copy the standalone output from the builder
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

USER nextjs

EXPOSE 3000

ENV PORT=3000
# set hostname to localhost
ENV HOSTNAME="0.0.0.0"

CMD ["node", "apps/web/server.js"]
