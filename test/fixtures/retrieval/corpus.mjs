// Synthetic, credential-free fixtures. No workspace files are read.
const file = (path, text) => {
  const value = new File([text], path.split('/').at(-1), {lastModified: 0});
  Object.defineProperty(value, 'webkitRelativePath', {value: `fixture/${path}`});
  return value;
};
export function retrievalCorpus(size = 100) {
  const files = [
    file('.gitignore', 'ignored/'),
    file('.env', 'retry policy excluded'),
    file('ignored/internal.js', 'retry policy excluded'),
    file('node_modules/vendor.js', 'retry policy excluded'),
    file('00-generated.log', 'retry policy diagnostic\n'.repeat(80)),
    file('docs/overview.md', 'retry policy overview\nrequest timeout overview\ncache invalidation overview'),
    file('src/network/retry-policy.js', 'export function retryPolicy() {}\n// retry policy uses exponential backoff'),
    file('src/network/timeout.js', '// request timeout aborts the pending request'),
    file('src/cache/invalidation.js', '// cache invalidation removes expired entries'),
    file('src/auth/session.js', '// session refresh rotates the local session'),
    file('src/ui/theme.js', '// theme preference controls dark mode'),
    file('zz/binary.txt', 'retry policy\0'),
  ];
  for (let i = files.length; i < size; i++) files.push(file(`lib/module-${String(i).padStart(4, '0')}.js`, '// unrelated utility\n'.repeat(40)));
  return {files, queries: [
    {id: 'noisy-log', query: 'retry policy', relevant: ['src/network/retry-policy.js']},
    {id: 'timeout', query: 'request timeout', relevant: ['src/network/timeout.js']},
    {id: 'cache', query: 'cache invalidation', relevant: ['src/cache/invalidation.js']},
    {id: 'session', query: 'session refresh', relevant: ['src/auth/session.js']},
    {id: 'theme', query: 'dark mode', relevant: ['src/ui/theme.js']},
    {id: 'semantic-gap', query: 'renew login', relevant: ['src/auth/session.js']},
    {id: 'no-answer', query: 'quantum teleportation', relevant: []},
  ]};
}
export function limitedCorpus(kind) {
  const files = kind === 'matches'
    ? [file('a.log', 'retry policy\n'.repeat(101))]
    : Array.from({length: 23}, (_, i) => file(`a-${String(i).padStart(2, '0')}.txt`, 'x'.repeat(250000)));
  files.push(file('zz/retry-policy.js', '// retry policy implementation'));
  return {files, queries: [{id: `${kind}-limit`, query: 'retry policy', relevant: ['zz/retry-policy.js']}]};
}
