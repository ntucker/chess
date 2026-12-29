/**
 * Asks an OpenAI model in Codex's cloud through the Codex CLI (`codex exec
 * --cloud`), on the ChatGPT plan it is signed in to: its requests count
 * against that plan's limits and cost nothing more, and this machine only
 * waits for them. CODEX_CLOUD_ENV holds the id of the cloud environment.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AiEffort, AiModel } from '@/lesson/lesson';

import { runCommand, type ModelOutput } from './command';

/** The id of the cloud environment; throws where none is set. */
export function cloudEnvironment(): string {
  const environment = process.env.CODEX_CLOUD_ENV;
  if (!environment) throw new Error('CODEX_CLOUD_ENV names no Codex cloud environment');
  return environment;
}

/**
 * One `codex exec --cloud` run, whose prompt is `system` and then `message`.
 * Resolves to the answer that `schema` (a JSON schema) shapes, as far as the
 * model keeps to it: the cloud takes no schema to hold it to.
 */
export async function codexJson(
  model: AiModel,
  system: string,
  message: string,
  schema: object,
  effort?: AiEffort,
): Promise<ModelOutput> {
  const environment = cloudEnvironment();
  const dir = mkdtempSync(join(tmpdir(), 'codex-'));
  const answer = join(dir, 'answer.json');
  try {
    const args = [
      'exec',
      '--cloud',
      '--env',
      environment,
      '--model',
      model,
      ...(effort ? ['--effort', effort] : []),
      '--output-last-message',
      answer,
      '-',
    ];
    const { code, out, err } = await runCommand(
      process.env.CODEX_BIN ?? 'codex',
      args,
      cloudPrompt(system, message, schema),
    );
    if (code !== 0) throw new Error(`codex exited ${code}: ${(err || out).slice(-600)}`);
    return { output: answerIn(readFileSync(answer, 'utf8')), cost: 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The cloud gives its agent a computer and instructions of its own, so the prompt says that it needs neither. */
const cloudPrompt = (system: string, message: string, schema: object) => `${system}

# How to answer

This is a writing task. Everything you need is in this message: run no command, open no file and use no skill. Reply once, with nothing but a JSON object that matches this JSON Schema:

${JSON.stringify(schema)}

# The user message

${message}`;

/** The JSON object in `reply`, whatever the model wrote around it. */
function answerIn(reply: string): unknown {
  // It writes some apostrophes curly, where every other note has straight ones.
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1).replaceAll('’', "'");
  try {
    return JSON.parse(json);
  } catch {
    throw new Error(`codex answered with no JSON: ${reply.slice(0, 300)}`);
  }
}
