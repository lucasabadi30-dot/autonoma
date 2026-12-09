import { logger, schedules, tasks } from '@trigger.dev/sdk';
import { SCHEDULE_TZ } from '@autonoma/shared';
import { heartbeat } from '../heartbeat.js';
import { captureTaskFailure } from '../sentry.js';

tasks.onFailure(({ ctx, error }) => {
  captureTaskFailure(ctx.task.id, error);
});

// Every 10 minutes, off the :00 minute (§9.2).
export const workerHeartbeat = schedules.task({
  id: 'worker-heartbeat',
  cron: { pattern: '3-59/10 * * * *', timezone: SCHEDULE_TZ },
  maxDuration: 60,
  run: async () => {
    const result = await heartbeat(new Date(), process.env);
    logger.info('worker heartbeat', { ...result });
    return result;
  },
});
