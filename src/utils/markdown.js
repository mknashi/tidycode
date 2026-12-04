import { marked } from 'marked';
import DOMPurify from 'dompurify';

// marked passes raw HTML through untouched, so anything it renders into the
// app must go through here first; otherwise a .md file (or an AI reply) could
// run script inside Tidy Code.
export function sanitizeHtml(html) {
  return DOMPurify.sanitize(String(html ?? ''));
}

export function renderMarkdown(text, options) {
  return sanitizeHtml(marked.parse(String(text ?? ''), options));
}

// AI note previews must not execute markup or load unsolicited remote media.
export function sanitizeAIHtml(html) {
  return DOMPurify.sanitize(String(html ?? ''), { FORBID_TAGS: ['img','video','audio','source','iframe','object','embed','link','style','svg','math','image','picture'], FORBID_ATTR: ['style'] });
}
