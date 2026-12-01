import type { Property } from '../types/types';
import type { Audit, AuditFreshnessStatus } from '../services/AuditService';

export const AUDIT_SCOPE_DISCLAIMER =
  'This is an administrative readiness check based on document verification status and listing data completeness. It does not confirm legal compliance, ownership, title validity, or sale probability.';

export const READINESS_ESTIMATE_DISCLAIMER =
  'Both values use the same weighted document-verification calculation. This is a readiness-based estimate, not a statistically validated probability of sale or a guarantee of transaction success.';

export const FRESHNESS_COPY: Record<AuditFreshnessStatus, { label: string; description: string; className: string }> = {
  CURRENT: {
    label: 'Current',
    description: "Current assessment: The tracked property information has not changed since this audit was generated.",
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  STALE: {
    label: 'Outdated',
    description: "Historical assessment — property information has changed since this audit was generated. The narrative below reflects the property's information at the time of that audit and should not be treated as its current readiness assessment.",
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  UNKNOWN: {
    label: 'Cannot Verify',
    description: "Historical assessment — the system cannot confirm whether the property's tracked information has changed since this audit was generated. Do not treat this narrative as a confirmed assessment of current property readiness.",
    className: 'bg-slate-100 text-slate-700 border-slate-300',
  },
};

export const getFreshnessStatus = (audit: Audit): AuditFreshnessStatus =>
  audit.freshnessStatus === 'CURRENT' || audit.freshnessStatus === 'STALE'
    ? audit.freshnessStatus
    : 'UNKNOWN';

export const formatFreshnessValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return 'Not available';
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : 'None';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return 'Not available';
};

export const formatAuditDate = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

const FALLBACK_REASON_LABELS: Record<string, string> = {
  AI_UNAVAILABLE: 'AI analysis unavailable',
  AI_INVALID_RESPONSE: 'AI response was invalid',
  AI_CONTRADICTORY_RESPONSE: 'AI response contradicted the computed facts',
};

const NOT_AVAILABLE = 'Not available';

const textOrNotAvailable = (value: unknown) =>
  value === null || value === undefined || (typeof value === 'string' && !value.trim())
    ? NOT_AVAILABLE
    : String(value);

export interface AuditReportTextInput {
  audit: Audit;
  property: Property;
  complianceScore: number;
  estimatedSuccessRate: number;
  riskLevel: string;
  verifiedDocumentCount: number;
  pendingDocumentNames: string[];
  missingDocumentNames: string[];
  unknownStatusDocuments: string[];
}

/**
 * Builds a plain-text copy of the audit currently shown in the modal.
 * Uses the same stored/derived values the modal renders; the stored summary
 * and recommendation are copied verbatim.
 */
export const buildAuditReportText = ({
  audit,
  property,
  complianceScore,
  estimatedSuccessRate,
  riskLevel,
  verifiedDocumentCount,
  pendingDocumentNames,
  missingDocumentNames,
  unknownStatusDocuments,
}: AuditReportTextInput): string => {
  const isWeighted = Boolean(audit.methodologyVersion);
  const scoreLabel = isWeighted ? 'Document Readiness Score' : 'Legacy Compliance Score';
  const successLabel = isWeighted ? 'Estimated Listing Success Rate' : 'Legacy Success Rate';
  const freshnessStatus = getFreshnessStatus(audit);
  const freshness = FRESHNESS_COPY[freshnessStatus];
  const weightFor = (key: 'deed' | 'tax' | 'survey') => {
    const weight = audit.documentWeights?.[key];
    return typeof weight === 'number' && Number.isFinite(weight)
      ? `${Math.round(weight * (weight <= 1 ? 100 : 1))}%`
      : NOT_AVAILABLE;
  };
  const statusFor = (key: 'deed' | 'tax' | 'survey') =>
    textOrNotAvailable(audit.documentStatuses?.[key]);

  const narrativeOrigin =
    audit.narrativeOrigin === 'AI_GENERATED'
      ? 'AI-generated narrative'
      : audit.narrativeOrigin === 'SYSTEM_FALLBACK'
      ? 'System-generated fallback'
      : 'Historical narrative — origin not recorded';

  const lines: string[] = [
    'TERRAGUIDE – AI-ASSISTED PROPERTY COMPLIANCE AUDIT',
    '',
    'PROPERTY INFORMATION',
    `Property: ${textOrNotAvailable(property.title?.trim() || property.name)}`,
    `Property ID: ${textOrNotAvailable(property.id)}`,
    `Property Type: ${textOrNotAvailable(property.type)}`,
    `Listing Status: ${textOrNotAvailable(property.status)}`,
    `Location: ${textOrNotAvailable(property.location)}`,
    `Audit Date: ${audit.generatedAt ? formatAuditDate(audit.generatedAt) : NOT_AVAILABLE}`,
    `Audit Record ID: ${textOrNotAvailable(audit.id)}`,
    `Methodology: ${textOrNotAvailable(audit.methodologyVersion ?? 'Legacy (not recorded)')}`,
    '',
    'FACT MATRIX',
    `${scoreLabel}: ${complianceScore}%`,
    `${successLabel}: ${estimatedSuccessRate}%`,
    `Risk Assessment: ${riskLevel} Risk`,
    '',
    'DOCUMENT VERIFICATION',
    `Title Deed: ${weightFor('deed')} – ${statusFor('deed')}`,
    `Tax Declaration: ${weightFor('tax')} – ${statusFor('tax')}`,
    `Survey Plan: ${weightFor('survey')} – ${statusFor('survey')}`,
    `Verified Documents: ${verifiedDocumentCount} / ${textOrNotAvailable(audit.totalDocuments)}`,
    `Pending: ${pendingDocumentNames.length > 0 ? pendingDocumentNames.join(', ') : 'None'}`,
    `Missing: ${missingDocumentNames.length > 0 ? missingDocumentNames.join(', ') : 'None'}`,
  ];

  if (unknownStatusDocuments.length > 0) {
    lines.push(`Unknown status: ${unknownStatusDocuments.join(', ')}`);
  }

  lines.push(
    '',
    'READINESS-BASED ESTIMATE',
    `Document Readiness Score: ${complianceScore}% -> ${complianceScore}%`,
    `Estimated Listing Success Rate: ${estimatedSuccessRate}% -> ${estimatedSuccessRate}%`,
    READINESS_ESTIMATE_DISCLAIMER,
    '',
    'AUDIT FRESHNESS',
    `Status: ${freshness.label}`,
    `Explanation: ${freshness.description}`,
  );

  if (freshnessStatus === 'STALE') {
    const staleReasons = (audit.staleReasons ?? []).filter(
      (reason) => reason && typeof reason.label === 'string' && reason.label.trim()
    );
    if (staleReasons.length > 0) {
      lines.push('Changed since audit:');
      staleReasons.forEach((reason) => {
        lines.push(
          `- ${reason.label}: Previous: ${formatFreshnessValue(reason.previousValue)}; Current: ${formatFreshnessValue(reason.currentValue)}`
        );
      });
    } else {
      lines.push('Tracked property information changed, but no individual change details were returned.');
    }
  }

  lines.push('', 'NARRATIVE ORIGIN', narrativeOrigin);
  if (audit.narrativeOrigin === 'SYSTEM_FALLBACK') {
    lines.push(
      `Fallback reason: ${
        audit.narrativeFallbackReason
          ? FALLBACK_REASON_LABELS[audit.narrativeFallbackReason] ?? audit.narrativeFallbackReason
          : NOT_AVAILABLE
      }`
    );
  }

  lines.push(
    '',
    'ASSESSMENT NARRATIVE',
    textOrNotAvailable(audit.summary),
    '',
    'ADMINISTRATIVE RECOMMENDATION',
    textOrNotAvailable(audit.recommendation),
    '',
    'DISCLAIMER',
    AUDIT_SCOPE_DISCLAIMER,
  );

  if (!audit.methodologyVersion) {
    lines.push(
      'This is a legacy audit generated with the previous calculation method. Its historical values are preserved and are not reinterpreted as weighted results.'
    );
  }

  return lines.join('\n');
};
