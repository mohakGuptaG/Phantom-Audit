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

export type FunnelStage = "PRODUCT" | "CART" | "CHECKOUT" | "ORDER_REVIEW";

export type PageType = FunnelStage | "UNKNOWN";

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UIElementEvidence {
  tag: string;
  text: string;
  type?: string;
  name?: string;
  id?: string;
  href?: string;
  checked?: boolean;
  disabled?: boolean;
  value?: string;
  selectedValue?: string;
  selectedLabel?: string;
  boundingBox?: BoundingBox;
}

export interface PageEvidence {
  stage: PageType;
  url: string;
  visibleText: string;
  buttons: UIElementEvidence[];
  checkboxes: UIElementEvidence[];
  radios: UIElementEvidence[];
  inputs: UIElementEvidence[];
  labels: UIElementEvidence[];
  links: UIElementEvidence[];
  prices: string[];
  fees: string[];
}

export interface ScreenshotCapture {
  stage: FunnelStage;
  filePath: string;
  capturedAt: string;
}

export interface CheckoutFunnelOptions {
  url: string;
  scanId?: string;
  outputDir?: string;
  headless?: boolean;
  timeoutMs?: number;
  onStatusChange?: (status: AutomationStatus) => Promise<void> | void;
  onLog?: (entry: NavigationLogEntry) => void;
}

export interface CheckoutFunnelResult {
  success: boolean;
  finalUrl: string;
  reachedStages: FunnelStage[];
  screenshots: ScreenshotCapture[];
  evidence: PageEvidence[];
  logs: NavigationLogEntry[];
  error?: AutomationErrorInfo;
}
