import Anthropic from '@anthropic-ai/sdk';
import { createLogger, truncateText } from '@job-bot/shared';
import { CVSchema } from './schema.js';
import type { CV } from './schema.js';

const logger = createLogger('tailor');

// Cached at the prefix level — identical across all calls, so every call after
// the first hits the cache and costs ~10% of full input token price.
const SYSTEM_PROMPT = `You are a professional CV consultant specializing in German tech jobs.

Rules (strictly enforced):
- NEVER fabricate, invent, or embellish experience, skills, or qualifications
- Only reorder, emphasize, de-emphasize, and adjust tone of existing content
- Mirror the job description's language and terminology where truthful
- Use precise, results-oriented German work culture tone
- All experience bullet points must start with a strong past-tense action verb
- Summary: max 3 sentences, 50–150 words, no filler phrases

Output contract:
- Return ONLY a valid JSON object matching the input CV schema exactly
- No markdown fences, no code blocks, no explanatory text — raw JSON only
- If a section cannot be meaningfully tailored, return it unchanged
- Preserve all personal contact details exactly as provided`;

function buildUserPrompt(jd: string, cv: CV): string {
  const truncatedJd = truncateText(jd, 6000);
  return `Job Description:
---
${truncatedJd}
---

Base CV (JSON):
---
${JSON.stringify(cv, null, 2)}
---

Return the tailored CV as raw JSON. Apply these changes in priority order:
1. Rewrite personal.summary to directly mirror the role's language (3 sentences max)
2. Reorder skills.primary to front-load keywords that appear in the JD
3. Within each experience entry, reorder bullets by relevance to this specific JD
4. Do not change: dates, company names, job titles, contact details, or education
5. Add relevant JD keywords to experience tags where they honestly apply`;
}

export class TailorError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'TailorError';
  }
}

export async function tailorCV(
  jd: string,
  cv: CV,
  apiKey: string,
  maxRetries = 2,
): Promise<CV> {
  const client = new Anthropic({ apiKey });

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await client.messages.create({
        model: 'claude-sonnet-4-6',
        max_tokens: 4096,
        system: [
          {
            type: 'text',
            text: SYSTEM_PROMPT,
            // Prompt caching: system prompt is identical across all calls
            cache_control: { type: 'ephemeral' },
          },
        ],
        messages: [{ role: 'user', content: buildUserPrompt(jd, cv) }],
      });

      const block = response.content[0];
      if (block?.type !== 'text') {
        throw new TailorError('Claude returned non-text content block');
      }

      // Strip any accidental markdown fences before parsing
      const raw = block.text.trim().replace(/^```(?:json)?\n?/, '').replace(/\n?```$/, '');

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new TailorError(`JSON parse failed on attempt ${attempt + 1}`, raw);
      }

      const validated = CVSchema.safeParse(parsed);
      if (validated.success) {
        logger.info('CV tailored successfully', {
          attempt: attempt + 1,
          inputTokens: response.usage.input_tokens,
          outputTokens: response.usage.output_tokens,
          cacheReadTokens: (response.usage as Record<string, unknown>)['cache_read_input_tokens'],
        });
        return validated.data;
      }

      const issues = validated.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      throw new TailorError(`Schema validation failed: ${issues.join(', ')}`);
    } catch (err) {
      if (attempt === maxRetries) {
        throw err instanceof TailorError ? err : new TailorError('Max retries exceeded', err);
      }
      const backoffMs = Math.pow(2, attempt + 1) * 1000;
      logger.warn(`Tailor attempt ${attempt + 1} failed, retrying in ${backoffMs}ms`, {
        error: err instanceof Error ? err.message : String(err),
      });
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }

  throw new TailorError('unreachable');
}
