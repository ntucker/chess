/**
 * Asks Claude through the Claude Code CLI (`claude -p`), on the account it is
 * signed in to (or CLAUDE_CODE_OAUTH_TOKEN in CI), so it needs no API key.
 */
import type { AiModel } from '@/lesson/lesson';

import type { Effort } from './ask';
import { runCommand, type ModelOutput } from './command';

/**
 * One `claude -p` run with no tools: `system` as the system prompt and `message`
 * as the message. Resolves to the answer that `schema` (a JSON schema) shapes,
 * and what the run cost at list price.
 */
export async function claudeJson(
  model: AiModel,
  system: string,
  message: string,
  schema: object,
  effort?: Effort,
): Promise<ModelOutput> {
  const args = [
    '-p',
    '--model',
    model,
    ...(effort ? ['--effort', effort] : []),
    '--system-prompt',
    system,
    '--json-schema',
    JSON.stringify(schema),
    '--output-format',
    'json',
    '--tools',
    '',
    '--strict-mcp-config',
    '--setting-sources',
    '',
    '--no-session-persistence',
  ];
  const { code, out, err } = await runCommand(process.env.CLAUDE_BIN ?? 'claude', args, message, {
    // The CLI keeps each prompt for an hour, which costs more to write; only the system prompt is
    // read again, within minutes.
    FORCE_PROMPT_CACHING_5M: '1',
  });
  let result: {
    is_error?: boolean;
    result?: string;
    structured_output?: unknown;
    total_cost_usd?: number;
  };
  try {
    result = JSON.parse(out);
  } catch {
    throw new Error(`claude exited ${code}: ${err || out}`);
  }
  if (code !== 0 || result.is_error)
    throw new Error(`claude exited ${code}: ${result.result ?? err}`);
  return { output: result.structured_output, cost: result.total_cost_usd ?? 0 };
}
