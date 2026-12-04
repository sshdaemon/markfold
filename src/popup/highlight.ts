export interface TextPart {
  text: string;
  match: boolean;
}

/** Splits a text into the stretches that match one of the words and the stretches between them. */
export function splitMatches(text: string, tokens: string[]): TextPart[] {
  if (tokens.length === 0) return text ? [{ text, match: false }] : [];
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pieces = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  return pieces.map((piece, i) => ({ text: piece, match: i % 2 === 1 })).filter((part) => part.text);
}
