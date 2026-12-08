/** Build identity reported by /health. Railway sets RAILWAY_GIT_COMMIT_SHA. */
export const BUILD = {
  service: 'ops-api',
  commit: process.env.RAILWAY_GIT_COMMIT_SHA ?? process.env.GIT_COMMIT_SHA ?? 'dev',
  env: process.env.APP_ENV ?? 'local',
} as const;
