import { NavigationLogEntry, NavigationLogLevel } from "../types";

/**
 * Collects structured navigation and interaction events during an automation run.
 */
export class NavigationLogger {
  private readonly entries: NavigationLogEntry[] = [];

  constructor(private readonly onLog?: (entry: NavigationLogEntry) => void) {}

  log(
    level: NavigationLogLevel,
    event: string,
    url?: string,
    details?: Record<string, unknown>
  ): NavigationLogEntry {
    const entry: NavigationLogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      ...(url !== undefined ? { url } : {}),
      ...(details !== undefined ? { details } : {})
    };

    this.entries.push(entry);
    this.onLog?.(entry);
    return entry;
  }

  info(event: string, url?: string, details?: Record<string, unknown>): NavigationLogEntry {
    return this.log("info", event, url, details);
  }

  warn(event: string, url?: string, details?: Record<string, unknown>): NavigationLogEntry {
    return this.log("warn", event, url, details);
  }

  error(event: string, url?: string, details?: Record<string, unknown>): NavigationLogEntry {
    return this.log("error", event, url, details);
  }

  getEntries(): NavigationLogEntry[] {
    return [...this.entries];
  }
}
