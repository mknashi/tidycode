import test from 'node:test';
import assert from 'node:assert/strict';
import {rankSearchMatches, relevanceMetrics, runBenchmark} from '../scripts/benchmark-project-search.mjs';

test('ranking prioritizes matching paths, keeps original ties, deduplicates without mutating results', () => {
  const hits = [
    {path: 'a.log', line: 1, preview: 'retry policy'},
    {path: 'a.log', line: 2, preview: 'retry policy'},
    {path: 'src/retry-policy.js', line: 3, preview: 'retry policy'},
    {path: 'z.log', line: 1, preview: 'retry policy'},
  ];
  const before = structuredClone(hits);
  assert.deepEqual(rankSearchMatches(hits, 'retry policy').map(hit => hit.path), ['src/retry-policy.js', 'a.log', 'z.log']);
  assert.deepEqual(hits, before);
});
test('file relevance does not reward repeated excerpts or penalize known no-answer queries as recall failures', () => {
  const hits = Array.from({length: 5}, () => ({path: 'relevant.js'}));
  assert.deepEqual(relevanceMetrics(hits, ['relevant.js', 'absent.js']), {recallAt5: .5, reciprocalRank: 1, precisionAt5: .2, falsePositive: null});
  assert.equal(relevanceMetrics([], []).falsePositive, false);
  assert.equal(relevanceMetrics(hits, []).falsePositive, true);
  assert.equal(relevanceMetrics([], ['missing']).reciprocalRank, 0);
});
test('benchmark exposes ranking gains and unrecoverable match, byte and vocabulary gaps', async () => {
  const report = await runBenchmark({iterations: 1, sizes: [100]});
  assert.equal(report.cases.length, 9);
  const noisy = report.cases.find(row => row.queryId === 'noisy-log');
  assert.equal(noisy.baseline.recallAt5, 0);
  assert.equal(noisy.experimentalRanking.recallAt5, 1);
  for (const id of ['matches-limit', 'bytes-limit', 'semantic-gap']) {
    const row = report.cases.find(row => row.queryId === id);
    assert.equal(row.experimentalRanking.recallAt5, 0);
    if (id !== 'semantic-gap') assert(row.limited);
  }
  for (const row of report.cases) {
    assert(row.bytesScanned <= 5 * 1024 * 1024);
    assert(row.returnedMatches <= 100);
    assert(row.searchLatencyMs.p95 >= 0);
    assert(!row.baselineTop5.some(hit => /excluded|\.env|node_modules|ignored/.test(hit.path)));
  }
  await assert.rejects(runBenchmark({iterations: 0}), /positive integer/);
});
