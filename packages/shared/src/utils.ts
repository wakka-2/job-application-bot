import { randomUUID } from 'crypto';

export const uuid = () => randomUUID();

/** Uniform random delay between min and max milliseconds */
export const delay = (minMs: number, maxMs: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, minMs + Math.random() * (maxMs - minMs)));

/** Parse remote type from raw location string */
export function parseRemote(location: string): 0 | 1 | 2 {
  const lower = location.toLowerCase();
  if (lower.includes('remote')) return 2;
  if (lower.includes('hybrid')) return 1;
  return 0;
}

/** Truncate text to a maximum character count at a word boundary */
export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const truncated = text.slice(0, maxChars);
  const lastSpace = truncated.lastIndexOf(' ');
  return lastSpace > maxChars * 0.8 ? truncated.slice(0, lastSpace) + '...' : truncated + '...';
}

/** Format a Date as ISO8601 string for SQLite storage */
export const toISO = (d: Date = new Date()): string => d.toISOString();
