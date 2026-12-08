import { health } from '../../../src/health';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json(health(process.env), { headers: { 'cache-control': 'no-store' } });
}
