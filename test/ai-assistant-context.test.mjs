import test from 'node:test';
import assert from 'node:assert/strict';
import { snapshotAttachment, messageWithContext, historyAttachment } from '../src/services/ai/chat/context.js';
import { validateSessions } from '../src/services/ai/chat/history.js';

test('context freezes selected content and does not attach unrelated document state', () => {
  const tab = { id: 1, title: 'file.js', content: 'original' };
  const attachment = snapshotAttachment(tab);
  tab.content = 'changed';
  assert.equal(attachment.content, 'original');
  const request = messageWithContext({ content: 'Review', attachments: [attachment] });
  assert.match(request, /original/);
  assert.doesNotMatch(request, /changed|sourceContent/);
  assert.equal(historyAttachment(attachment).sourceContent, undefined);
});

test('selections and attachment bounds are explicit', () => {
  const excerpt = snapshotAttachment({ id: 1, title: 'code.js', content: 'a\nb' }, 'b');
  assert.equal(excerpt.kind, 'selection');
  assert.equal(excerpt.content, 'b');
  assert.throws(() => snapshotAttachment({ title: 'large', content: 'x'.repeat(100001) }));
  assert.throws(() => snapshotAttachment({ title: 'Welcome', content: 'welcome' }));
  assert.throws(() => snapshotAttachment({ title: 'empty', content: '' }));
});

test('history migration rejects malformed source data rather than discarding it', () => {
  assert.throws(() => validateSessions({ sessions: [] }));
  assert.throws(() => validateSessions([{ id: 'a', title: 'A', messages: [{ role: 'system', content: 'untrusted' }] }]));
  assert.throws(() => validateSessions([{ id: 'a', title: 'A', messages: [{ role: 'user', content: 'test', attachments: 'bad' }] }]));
  assert.throws(() => validateSessions([{ id: 'a', title: 'A', messages: [] }, { id: 'a', title: 'Duplicate', messages: [] }]));
  assert.equal(validateSessions([{ id: 'a', title: 'A', messages: [{ role: 'user', content: 'valid' }] }]).length, 1);
});
