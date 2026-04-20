import { z } from 'zod';

const EnvSchema = z.object({
  ANTHROPIC_API_KEY: z.string().min(1, 'ANTHROPIC_API_KEY is required'),
  TELEGRAM_BOT_TOKEN: z.string().min(1, 'TELEGRAM_BOT_TOKEN is required'),
  TELEGRAM_CHAT_ID: z.string().min(1, 'TELEGRAM_CHAT_ID is required'),
  DATABASE_PATH: z.string().default('./data/jobs.db'),
  PDF_OUTPUT_DIR: z.string().default('./data/cvs'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['info', 'warn', 'error']).default('info'),
  CAPTCHA_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof EnvSchema>;

function loadConfig(): Env {
  const result = EnvSchema.safeParse(process.env);
  if (!result.success) {
    const missing = result.error.issues.map((i) => i.path.join('.'));
    throw new Error(`Invalid environment configuration. Missing or invalid: ${missing.join(', ')}`);
  }
  return result.data;
}

// Singleton — parsed once at startup, throws immediately if invalid
export const config = loadConfig();
