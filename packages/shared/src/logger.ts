import type { LogLevel, LogModule } from './types.js';

interface LogEntry {
  level: LogLevel;
  module: LogModule;
  message: string;
  context?: Record<string, unknown>;
  timestamp: string;
}

type LogSink = (entry: LogEntry) => void;

const sinks: LogSink[] = [];

export function addSink(sink: LogSink): void {
  sinks.push(sink);
}

function emit(level: LogLevel, module: LogModule, message: string, context?: Record<string, unknown>): void {
  const entry: LogEntry = {
    level,
    module,
    message,
    context,
    timestamp: new Date().toISOString(),
  };

  // Always write to stdout in development
  if (process.env['NODE_ENV'] !== 'production') {
    const prefix = `[${entry.timestamp}] [${level.toUpperCase()}] [${module}]`;
    if (context) {
      console.warn(`${prefix} ${message}`, JSON.stringify(context));
    } else {
      console.warn(`${prefix} ${message}`);
    }
  }

  for (const sink of sinks) {
    sink(entry);
  }
}

export function createLogger(module: LogModule) {
  return {
    info: (message: string, context?: Record<string, unknown>) => emit('info', module, message, context),
    warn: (message: string, context?: Record<string, unknown>) => emit('warn', module, message, context),
    error: (message: string, context?: Record<string, unknown>) => emit('error', module, message, context),
  };
}

export type Logger = ReturnType<typeof createLogger>;
