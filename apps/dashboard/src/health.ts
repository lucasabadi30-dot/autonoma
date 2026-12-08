/** Payload of GET /api/health (pure, unit-tested). */
export interface Health {
  status: 'ok';
  service: 'dashboard';
  commit: string;
  env: string;
}

export function health(env: Record<string, string | undefined>): Health {
  return {
    status: 'ok',
    service: 'dashboard',
    commit: env.VERCEL_GIT_COMMIT_SHA ?? env.GIT_COMMIT_SHA ?? 'dev',
    env: env.APP_ENV ?? env.VERCEL_ENV ?? 'local',
  };
}
