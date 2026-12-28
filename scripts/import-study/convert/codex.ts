/**
 * Asks an OpenAI model through the Codex CLI (`codex exec`), on the ChatGPT
 * plan it is signed in to, so its requests count against that plan's limits
 * and cost nothing more.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AiModel } from '@/lesson/lesson';

import type { Effort } from './ask';
import { runCommand, type ModelOutput } from './command';

/**
 * One `codex exec` run that reads and changes no files: `system` in place of
 * Codex's own instructions and `message` as the message. Resolves to the
 * answer that `schema` (a JSON schema) shapes.
 */
export async function codexJson(
  model: AiModel,
  system: string,
  message: string,
  schema: object,
  effort?: Effort,
): Promise<ModelOutput> {
  // Codex reads the instructions and the schema from files, and works in a folder: an empty one here.
  const dir = mkdtempSync(join(tmpdir(), 'codex-'));
  const [instructions, shape, answer] = ['system.md', 'schema.json', 'answer.json'].map((name) =>
    join(dir, name),
  );
  try {
    writeFileSync(instructions, system);
    writeFileSync(shape, JSON.stringify(strictSchema(schema)));
    const args = [
      'exec',
      '--model',
      model,
      ...(effort ? ['--effort', effort] : []),
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--ephemeral',
      '--ignore-user-config',
      '--ignore-rules',
      '--no-subagents',
      '--cd',
      dir,
      '--config',
      `model_instructions_file=${JSON.stringify(instructions)}`,
      '--output-schema',
      shape,
      '--output-last-message',
      answer,
      '-',
    ];
    const { code, out, err } = await runCommand(process.env.CODEX_BIN ?? 'codex', args, message);
    if (code !== 0) throw new Error(`codex exited ${code}: ${(err || out).slice(-600)}`);
    // It writes some apostrophes curly, where every other note has straight ones.
    const written = readFileSync(answer, 'utf8').replaceAll('’', "'");
    return { output: withoutNulls(JSON.parse(written)), cost: 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

type Schema = Record<string, unknown>;

/**
 * `schema` as OpenAI's strict mode takes it: every property required, an
 * optional one allowing null instead (`withoutNulls` takes those out again),
 * no `const`, and a type beside each enum, whose values are all strings here.
 */
export function strictSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(strictSchema);
  if (typeof schema !== 'object' || schema === null) return schema;
  const node = schema as Schema;
  if ('const' in node) return { type: 'string', enum: [node.const] };
  if ('enum' in node) return { type: 'string', enum: node.enum };
  if (node.type !== 'object')
    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, strictSchema(value)]),
    );
  const required = node.required as readonly string[];
  return {
    ...node,
    required: Object.keys(node.properties as Schema),
    properties: Object.fromEntries(
      Object.entries(node.properties as Schema).map(([name, value]) => {
        const strict = strictSchema(value);
        return [name, required.includes(name) ? strict : { anyOf: [strict, { type: 'null' }] }];
      }),
    ),
  };
}

function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, inner]) =>
      inner === null ? [] : [[key, withoutNulls(inner)]],
    ),
  );
}
