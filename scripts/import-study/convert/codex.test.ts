import { expect, it } from '@jest/globals';

import { strictSchema } from './codex';

it('asks for every property, an optional one as its value or null, and types each enum', () => {
  const schema = {
    type: 'object',
    properties: {
      type: { const: 'plan' },
      side: { enum: ['white', 'black'] },
      goals: { type: 'array', items: { type: 'string' } },
    },
    required: ['type', 'side'],
    additionalProperties: false,
  };
  expect(strictSchema({ anyOf: [schema] })).toEqual({
    anyOf: [
      {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['plan'] },
          side: { type: 'string', enum: ['white', 'black'] },
          goals: { anyOf: [{ type: 'array', items: { type: 'string' } }, { type: 'null' }] },
        },
        required: ['type', 'side', 'goals'],
        additionalProperties: false,
      },
    ],
  });
});
