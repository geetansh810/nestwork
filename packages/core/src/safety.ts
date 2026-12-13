export interface SecretFinding {
  file: string;
  line: number;
  rule: string;
}

export interface RiskReport {
  score: number;
  level: "low" | "medium" | "high";
  reasons: string[];
  /** Changed files that match a protected path. */
  protected: string[];
}

export type SafetyReport = RiskReport & { secrets: SecretFinding[] };
