import { handleApi, type Env } from './app';
import { handleMcp } from './mcp';
import { housekeeping, sendDuePushes } from './cron';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // The MCP endpoint an AI assistant connects to.
    if (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return handleMcp(req, env);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApi(req, env, url.pathname.slice(4) || '/');
    }
    // Everything else is the web app (static assets, SPA fallback).
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(sendDuePushes(env));
    const d = new Date(event.scheduledTime);
    if (d.getUTCHours() === 20 && d.getUTCMinutes() === 0) ctx.waitUntil(housekeeping(env)); // 03:00 in Vietnam
  },
} satisfies ExportedHandler<Env>;
