import { z } from 'zod';

export const PersonalSchema = z.object({
  name: z.string().min(1),
  title: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  location: z.string().min(1),
  linkedin: z.string().url().optional(),
  github: z.string().url().optional(),
  summary: z.string().min(10).max(800),
});

export const ExperienceEntrySchema = z.object({
  company: z.string().min(1),
  role: z.string().min(1),
  period: z.string().min(1), // "2022-01 – 2024-06"
  location: z.string().optional(),
  bullets: z.array(z.string().min(10)).min(1).max(8),
  tags: z.array(z.string()),
});

export const SkillsSchema = z.object({
  primary: z.array(z.string()).min(1),
  secondary: z.array(z.string()),
  tools: z.array(z.string()),
});

export const EducationEntrySchema = z.object({
  institution: z.string().min(1),
  degree: z.string().min(1),
  field: z.string().optional(),
  year: z.number().int().min(1950).max(2100),
});

export const LanguageEntrySchema = z.object({
  language: z.string().min(1),
  level: z.enum(['Native', 'C2', 'C1', 'B2', 'B1', 'A2', 'A1']),
});

export const CVSchema = z.object({
  personal: PersonalSchema,
  experience: z.array(ExperienceEntrySchema).min(1),
  skills: SkillsSchema,
  education: z.array(EducationEntrySchema),
  languages: z.array(LanguageEntrySchema).min(1),
  certifications: z.array(z.string()).optional(),
});

export type CV = z.infer<typeof CVSchema>;
export type PersonalInfo = z.infer<typeof PersonalSchema>;
export type ExperienceEntry = z.infer<typeof ExperienceEntrySchema>;
export type Skills = z.infer<typeof SkillsSchema>;
