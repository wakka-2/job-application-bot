import { getDb, closeDb } from './connection.js';
import { createJobRepository } from './jobs.js';
import { createCvVersionRepository } from './cv-versions.js';
import { createApplicationRepository } from './applications.js';
import { createLogRepository } from './logs.js';

export interface Repositories {
  jobs: ReturnType<typeof createJobRepository>;
  cvVersions: ReturnType<typeof createCvVersionRepository>;
  applications: ReturnType<typeof createApplicationRepository>;
  logs: ReturnType<typeof createLogRepository>;
}

let _repos: Repositories | null = null;

export function initDb(dbPath: string): Repositories {
  if (_repos) return _repos;
  const db = getDb(dbPath);
  _repos = {
    jobs: createJobRepository(db),
    cvVersions: createCvVersionRepository(db),
    applications: createApplicationRepository(db),
    logs: createLogRepository(db),
  };
  return _repos;
}

export function getRepos(): Repositories {
  if (!_repos) throw new Error('Database not initialized. Call initDb() first.');
  return _repos;
}

export { closeDb };
export * from './jobs.js';
export * from './cv-versions.js';
export * from './applications.js';
