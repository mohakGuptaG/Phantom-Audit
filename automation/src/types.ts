export type NavigationLogLevel = "info" | "warn" | "error";

export interface NavigationLogEntry {
  timestamp: string;
  level: NavigationLogLevel;
  event: string;
  url?: string;
  details?: Record<string, unknown>;
}

export type AutomationStatus = "STARTING" | "NAVIGATING" | "FAILED";

export interface AutomationRunOptions {
  url: string;
  headless?: boolean;
  timeoutMs?: number;
  onStatusChange?: (status: AutomationStatus) => Promise<void> | void;
  onLog?: (entry: NavigationLogEntry) => void;
}

export interface ProductDetectionResult {
  isProductPage: boolean;
  title?: string;
  priceText?: string;
  addToCartFound: boolean;
  addToCartSucceeded: boolean;
}

export interface AutomationErrorInfo {
  code:
    | "INVALID_URL"
    | "BROWSER_LAUNCH_FAILED"
    | "NAVIGATION_FAILED"
    | "TIMEOUT"
    | "ELEMENT_NOT_FOUND"
    | "INTERACTION_FAILED"
    | "UNKNOWN_ERROR";
  message: string;
}

export interface AutomationRunResult {
  success: boolean;
  finalUrl: string;
  product: ProductDetectionResult;
  logs: NavigationLogEntry[];
  error?: AutomationErrorInfo;
}

export interface BrowserLaunchOptions {
  headless?: boolean;
  timeoutMs?: number;
}
