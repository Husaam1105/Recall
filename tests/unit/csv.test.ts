import { expect, it } from 'vitest';
import { parseCsv, readStatuses, writeStatuses } from '../../src/web/csv.ts';
it('parses quotes, commas and Windows line endings', () => expect(parseCsv('\uFEFFa,"b, ""c"""\r\n\r\nd,e')).toEqual([['a', 'b, "c"'], ['d', 'e']]));
it('matches names, slugs and links, and reports the rest', () => {
  const r = readStatuses('problem,status\nTwo Sum,Attempted\nn-queens,confident\nhttps://leetcode.com/problems/coin-change/,never\nMystery,attempted\nMin Stack,maybe\n');
  expect(r.states.map((s) => s.knowledge)).toEqual(['attempted', 'confident', 'never']); expect(r.unknown).toEqual(['Mystery', 'Min Stack']);
});
it('its own export can be imported again', () => expect(readStatuses(writeStatuses([{ problemId: 'two-sum', knowledge: 'confident', queuedAt: null, paused: false }], new Map(), 'neetcode150'))).toMatchObject({ unknown: [], states: expect.arrayContaining([{ problemId: 'two-sum', knowledge: 'confident' }]) }));
