import {performance} from 'node:perf_hooks';
import {pathToFileURL} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {prepareProject, projectFilter, searchProject} from '../src/services/ai/context/project.js';
import {retrievalCorpus, limitedCorpus} from '../test/fixtures/retrieval/corpus.mjs';

// Offline experiment only: rank the same bounded literal matches, with one
// excerpt per file. It cannot recover files omitted by the search limits.
export function rankSearchMatches(matches, query) {
  const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const scored = matches.map((hit, index) => {
    const path = hit.path.toLowerCase();
    const preview = hit.preview.toLowerCase();
    const score = terms.reduce((sum, term) => sum + (path.includes(term) ? 3 : 0) + (preview.includes(term) ? 1 : 0), 0);
    return {hit, index, score};
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  const seen = new Set();
  return scored.filter(({hit}) => {
    if (seen.has(hit.path)) return false;
    seen.add(hit.path); return true;
  }).map(({hit}) => hit);
}

export function relevanceMetrics(matches, relevant, k = 5) {
  const expected = new Set(relevant);
  const top = matches.slice(0, k);
  const found = new Set(top.filter(hit => expected.has(hit.path)).map(hit => hit.path));
  const first = matches.findIndex(hit => expected.has(hit.path));
  return {
    recallAt5: expected.size ? found.size / expected.size : null,
    reciprocalRank: expected.size ? (first < 0 ? 0 : 1 / (first + 1)) : null,
    // Duplicate excerpts do not count as multiple relevant documents.
    precisionAt5: expected.size ? found.size / k : null,
    falsePositive: expected.size ? null : matches.length > 0,
  };
}
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1];
export async function runBenchmark({iterations = 5, sizes = [100, 1000, 1900]} = {}) {
  if (!Number.isInteger(iterations) || iterations < 1) throw new Error('Iterations must be a positive integer.');
  const scenarios = sizes.map(size => ({name: `${size}-files`, ...retrievalCorpus(size)}));
  scenarios.push(...['matches', 'bytes'].map(kind => ({name: `${kind}-limit`, ...limitedCorpus(kind)})));
  const cases = [];
  for (const scenario of scenarios) {
    const project = await prepareProject(scenario.files);
    const filter = projectFilter(project.rules);
    for (const item of scenario.queries) {
      const latency = [], rankingLatency = [];
      let result, ranked, maxHeapDelta = 0, maxRssDelta = 0;
      // One unmeasured warm-up, identical to the measured operation.
      await searchProject(project, item.query, filter);
      for (let i = 0; i < iterations; i++) {
        const before = process.memoryUsage();
        const start = performance.now();
        result = await searchProject(project, item.query, filter);
        latency.push(performance.now() - start);
        const rankingStart = performance.now();
        ranked = rankSearchMatches(result.matches, item.query);
        rankingLatency.push(performance.now() - rankingStart);
        const after = process.memoryUsage();
        maxHeapDelta = Math.max(maxHeapDelta, after.heapUsed - before.heapUsed);
        maxRssDelta = Math.max(maxRssDelta, after.rss - before.rss);
      }
      if (result.matches.some(hit => filter(hit.path))) throw new Error('Search returned an excluded file.');
      cases.push({scenario: scenario.name, files: project.entries.length, queryId: item.id,
        relevant: item.relevant, returnedMatches: result.matches.length,
        bytesScanned: result.bytes, skipped: result.skipped, limited: result.limited,
        baseline: relevanceMetrics(result.matches, item.relevant),
        experimentalRanking: relevanceMetrics(ranked, item.relevant),
        baselineTop5: result.matches.slice(0, 5).map(({path, line}) => ({path, line})),
        rankedTop5: ranked.slice(0, 5).map(({path, line}) => ({path, line})),
        searchLatencyMs: {p50: percentile(latency, .5), p95: percentile(latency, .95)},
        rankingLatencyMs: {p50: percentile(rankingLatency, .5), p95: percentile(rankingLatency, .95)},
        memory: {maxObservedHeapDeltaBytes: maxHeapDelta, maxObservedRssDeltaBytes: maxRssDelta}});
    }
  }
  const answered = cases.filter(row => row.relevant.length);
  const average = (variant, key) => answered.reduce((sum, row) => sum + row[variant][key], 0) / answered.length;
  return {schemaVersion: 1, generatedAt: new Date().toISOString(),
    environment: {node: process.version, platform: process.platform, arch: process.arch}, iterations,
    method: 'Synthetic picker File objects; production literal search; one warm-up per query. Experimental path-term ranking with one excerpt per file uses only returned matches. No model, index, network, or user files.',
    limitations: 'Synthetic relevance labels are file-level, not a user study or semantic retrieval evaluation. Timing is warm Node runtime, not browser/desktop latency. Memory is sampled before/after search plus ranking, excludes fixture/project setup, is GC-sensitive and is not peak or retained index memory. Manual attachment quality is not measured. No production search behavior changes.',
    summary: Object.fromEntries(['baseline', 'experimentalRanking'].map(variant => [variant, {
      meanRecallAt5: average(variant, 'recallAt5'), meanReciprocalRank: average(variant, 'reciprocalRank'), meanPrecisionAt5: average(variant, 'precisionAt5')} ])), cases};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--output')) throw new Error('Usage: node scripts/benchmark-project-search.mjs [--output report.json]');
  const report = await runBenchmark();
  const json = JSON.stringify(report, null, 2) + '\n';
  if (args.length) await writeFile(args[1], json);
  else process.stdout.write(json);
  if (args.length) console.log(JSON.stringify({output: args[1], cases: report.cases.length, summary: report.summary}, null, 2));
}
