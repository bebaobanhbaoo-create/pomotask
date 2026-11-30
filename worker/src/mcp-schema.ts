/**
 * The shape of an MCP tool, and the little helpers that describe its input.
 * Kept apart from the tools themselves so several tool files can share them.
 */
import type { Env } from './app';

export type Args = Record<string, unknown>;

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  destructive?: boolean;
  run: (args: Args, env: Env, uid: string) => Promise<unknown>;
}

export const str = (d: string) => ({ type: 'string', description: d });
export const bool = (d: string) => ({ type: 'boolean', description: d });
export const int = (d: string, min?: number, max?: number) => ({
  type: 'integer',
  description: d,
  ...(min === undefined ? {} : { minimum: min }),
  ...(max === undefined ? {} : { maximum: max }),
});
export const enumOf = (values: string[], d: string) => ({ type: 'string', enum: values, description: d });
export const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const asString = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const fail = (message: string) => ({ error: message });
