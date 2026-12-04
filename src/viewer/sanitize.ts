import DOMPurify from 'dompurify';

const CONFIG = {
  // Allowed by default, but a doc has no use for them: styles restyle the page,
  // forms post, and SVG animation can set a link's address after the check.
  FORBID_TAGS: ['style', 'form', 'animate', 'animateMotion', 'animateTransform', 'set'],
  // The default list plus file:, so a doc can link to another local file by its full path.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|file):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};

/**
 * Parses rendered markdown, keeping only what cannot run code.
 *
 * The cleaned markup goes through a string on purpose. Removing an `on…`
 * attribute from a content script does not detach the handler the page already
 * compiled from it, so nodes that once carried one must never reach the page.
 */
export function sanitize(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = DOMPurify.sanitize(html, CONFIG);
  return template.content;
}
