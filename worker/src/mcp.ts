/**
 * MCP server: lets an AI assistant (Claude, or any MCP client) read this
 * account's tasks and plan work into it, using the subscription the user
 * already pays for instead of a metered API key.
 *
 * Transport: Streamable HTTP, stateless — one POST per JSON-RPC message, a
 * plain JSON response, no session id. Spec: 2025-11-25.
 *
 * Everything an assistant writes goes through the same validation the app's
 * JSON import uses, so a bad plan is rejected rather than half-applied.
 */
import { b64url, randomBytes, sha256Hex } from './crypto';
import { TOOLS, TOOL_BY_NAME } from './mcp-tools';
import type { Env } from './app';

export const PROTOCOL_VERSION = '2025-11-25';
const SERVER_NAME = 'pomotask';
const SERVER_VERSION = '1.0.0';

// ---------------------------------------------------------------- storage

const q = (env: Env, sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args);
const one = <T>(env: Env, sql: string, ...args: unknown[]) => q(env, sql, ...args).first<T>();
const all = async <T>(env: Env, sql: string, ...args: unknown[]) => (await q(env, sql, ...args).all<T>()).results;

// ---------------------------------------------------------------- connector keys

/** Mint a key for this account. The plain key is returned once and never stored. */
export async function createConnectorToken(env: Env, uid: string, name: string): Promise<string> {
  const token = 'pmt_' + b64url(randomBytes(24));
  await q(env, 'INSERT INTO connector_tokens (token_hash, user_id, name, created_at) VALUES (?, ?, ?, ?)', await sha256Hex(token), uid, name.slice(0, 40), Date.now()).run();
  return token;
}

export async function listConnectorTokens(env: Env, uid: string) {
  return all<{ token_hash: string; name: string; created_at: number; last_used_at: number | null }>(
    env,
    'SELECT token_hash, name, created_at, last_used_at FROM connector_tokens WHERE user_id = ? ORDER BY created_at DESC',
    uid,
  );
}

export async function revokeConnectorToken(env: Env, uid: string, hash: string) {
  await q(env, 'DELETE FROM connector_tokens WHERE user_id = ? AND token_hash = ?', uid, hash).run();
}

async function userForToken(env: Env, token: string): Promise<string | null> {
  const row = await one<{ user_id: string; token_hash: string }>(env, 'SELECT user_id, token_hash FROM connector_tokens WHERE token_hash = ?', await sha256Hex(token));
  if (!row) return null;
  await q(env, 'UPDATE connector_tokens SET last_used_at = ? WHERE token_hash = ?', Date.now(), row.token_hash).run();
  return row.user_id;
}

// ---------------------------------------------------------------- JSON-RPC

interface RpcReq {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

const rpcError = (id: RpcReq['id'], code: number, message: string, data?: unknown) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } });
const rpcResult = (id: RpcReq['id'], result: unknown) => ({ jsonrpc: '2.0', id: id ?? null, result });

/** A tool's answer: readable text plus the same data as JSON for the model to parse. */
const toolResult = (data: unknown, isError = false) => ({
  content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
  structuredContent: data && typeof data === 'object' && !Array.isArray(data) ? data : { result: data },
  isError,
});

async function handleRpc(msg: RpcReq, env: Env, uid: string): Promise<unknown | null> {
  switch (msg.method) {
    case 'initialize':
      return rpcResult(msg.id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, title: 'Pomotask', version: SERVER_VERSION },
        instructions:
          'Pomotask is the user\'s Pomodoro to-do app. Call get_context first to see their projects, open tasks and focus habits, then plan with create_tasks. Dates are YYYY-MM-DD in Asia/Ho_Chi_Minh; "today" and "tomorrow" also work. One pomodoro is the length in settings (25 minutes by default). Write in Vietnamese — the app is Vietnamese only.',
      });
    case 'notifications/initialized':
    case 'notifications/cancelled':
      return null; // notifications get no reply
    case 'ping':
      return rpcResult(msg.id, {});
    case 'tools/list':
      return rpcResult(msg.id, {
        tools: TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: { title: t.title, readOnlyHint: t.readOnly, destructiveHint: !!t.destructive, idempotentHint: t.readOnly, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const tool = TOOL_BY_NAME.get(name);
      if (!tool) return rpcError(msg.id, -32602, `Unknown tool: ${name}`);
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      try {
        const data = await tool.run(args, env, uid);
        const failed = !!data && typeof data === 'object' && 'error' in (data as Record<string, unknown>);
        return rpcResult(msg.id, toolResult(data, failed));
      } catch (e) {
        // A tool that blew up is a tool error, not a broken protocol: let the
        // model read it and try something else.
        return rpcResult(msg.id, toolResult({ error: (e as Error).message }, true));
      }
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

// ---------------------------------------------------------------- HTTP

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Streamable HTTP endpoint. Stateless: no session id is minted. */
export async function handleMcp(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get('origin');
  // Remote clients call server to server and send no Origin; a browser Origin
  // is only trusted if it is this app itself (guards against DNS rebinding).
  if (origin && origin !== new URL(req.url).origin) return json({ jsonrpc: '2.0', error: { code: -32600, message: 'Forbidden origin' } }, 403);

  if (req.method === 'GET' || req.method === 'DELETE') return new Response('Method Not Allowed', { status: 405 });
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

  const version = req.headers.get('mcp-protocol-version');
  if (version && version !== PROTOCOL_VERSION && version < '2025-03-26') {
    return json({ jsonrpc: '2.0', error: { code: -32600, message: 'Unsupported protocol version', data: { supported: [PROTOCOL_VERSION] } } }, 400);
  }

  // Preferred: a bearer token. Some clients can only put a secret in the URL,
  // so the key is also accepted as ?key= or as the last path segment.
  const auth = req.headers.get('authorization') ?? '';
  const url = new URL(req.url);
  const fromPath = /^\/mcp\/(.+)$/.exec(url.pathname)?.[1] ?? '';
  const token = (auth.startsWith('Bearer ') ? auth.slice(7) : url.searchParams.get('key') || decodeURIComponent(fromPath)).trim();
  const uid = token ? await userForToken(env, token) : null;
  if (!uid) {
    return json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized: set a Pomotask connector key as the bearer token' } }, 401, {
      'www-authenticate': 'Bearer realm="pomotask"',
    });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400);
  }

  const batch = Array.isArray(payload) ? (payload as RpcReq[]) : [payload as RpcReq];
  const out: unknown[] = [];
  for (const msg of batch) {
    const res = await handleRpc(msg ?? {}, env, uid);
    if (res) out.push(res);
  }
  // Notifications only: nothing to answer.
  if (!out.length) return new Response(null, { status: 202 });
  return json(Array.isArray(payload) ? out : out[0]);
}
