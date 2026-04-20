import type { CV } from './schema.js';

/**
 * TF-IDF keyword match score between a job description and a tailored CV.
 * Returns a value between 0.0 and 1.0.
 * Intentionally no external dependencies — fast, free, runs locally.
 */
export function scoreMatch(jd: string, cv: CV): number {
  const jdTokens = tokenize(jd);
  const cvText = extractCvText(cv);
  const cvTokens = tokenize(cvText);

  if (jdTokens.size === 0) return 0;

  const jdFreq = termFrequency(jdTokens);
  const cvFreq = termFrequency(cvTokens);

  // Weight: skills.primary matches count 2×, all other matches count 1×
  const primarySkillTerms = new Set(cv.skills.primary.flatMap((s) => tokenize(s)));

  let matchScore = 0;
  let maxPossible = 0;

  for (const [term, jdTf] of jdFreq) {
    const weight = primarySkillTerms.has(term) ? 2 : 1;
    maxPossible += jdTf * weight;
    if (cvFreq.has(term)) {
      matchScore += Math.min(jdTf, cvFreq.get(term)!) * weight;
    }
  }

  return maxPossible === 0 ? 0 : Math.round((matchScore / maxPossible) * 100) / 100;
}

function extractCvText(cv: CV): string {
  const parts: string[] = [
    cv.personal.summary,
    cv.skills.primary.join(' '),
    cv.skills.secondary.join(' '),
    cv.skills.tools.join(' '),
    ...cv.experience.flatMap((e) => [e.role, ...e.bullets, ...e.tags]),
  ];
  return parts.join(' ');
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9#+.\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2 && !STOP_WORDS.has(t)),
  );
}

function termFrequency(tokens: Set<string>): Map<string, number> {
  const freq = new Map<string, number>();
  for (const token of tokens) {
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return freq;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her',
  'was', 'one', 'our', 'out', 'day', 'get', 'has', 'him', 'his', 'how',
  'its', 'may', 'new', 'now', 'old', 'see', 'two', 'who', 'boy', 'did',
  'she', 'use', 'way', 'will', 'with', 'that', 'this', 'have', 'from',
  'they', 'been', 'said', 'each', 'which', 'their', 'what', 'there',
  'also', 'your', 'work', 'more', 'able', 'into', 'than', 'them',
]);
