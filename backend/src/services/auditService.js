import Property from '../models/Property.js';
import Audit from '../models/Audit.js';
import AppError from '../utils/errors.js';
import {
  generateComplianceInsights,
  createDeterministicFallbackNarrative,
  getAiFailureDiagnostics,
  logComplianceNarrativeFallback,
} from './aiService.js';
import {
  AUDIT_METHODOLOGY_VERSION,
  DOCUMENT_WEIGHTS,
  DOCUMENT_LABELS,
  calculateDocumentReadiness,
  classifyAuditRisk,
  assessPropertyReadiness,
  createReadinessSourceSnapshot,
  createReadinessFingerprint,
  compareReadinessFreshness,
} from '../utils/auditReadiness.js';

// How long (in milliseconds) to block a second audit for the same property
// after a successful generation. Prevents duplicate records from concurrent
// admin sessions or rapid successive clicks that bypass the UI lock.
const DUPLICATE_AUDIT_WINDOW_MS = 30_000;

// In-flight property lock to prevent concurrent requests arriving before the
// first Audit.create() finishes from both passing the DB recency check.
const inFlightAuditGenerations = new Set();

export async function generateAudit(propertyId, adminUserId) {
  const lockKey = String(propertyId);
  if (inFlightAuditGenerations.has(lockKey)) {
    throw new AppError(
      'An audit for this property is already in progress. Please wait a moment before trying again.',
      429,
      {
        error: 'DUPLICATE_AUDIT_REQUEST',
        retryAfterSeconds: Math.ceil(DUPLICATE_AUDIT_WINDOW_MS / 1000),
      }
    );
  }

  inFlightAuditGenerations.add(lockKey);
  try {
    // Guard against duplicate requests arriving from concurrent admin sessions
    // or accidental rapid retries. Checked first so no quota unit is consumed.
    const recentAudit = await Audit.findOne({
      propertyId,
      generatedAt: { $gt: new Date(Date.now() - DUPLICATE_AUDIT_WINDOW_MS) },
    })
      .select('_id generatedAt')
      .lean();

    if (recentAudit) {
      const secondsAgo = Math.round(
        (Date.now() - new Date(recentAudit.generatedAt).getTime()) / 1000
      );
      const waitSeconds = Math.max(
        1,
        Math.ceil(
          (DUPLICATE_AUDIT_WINDOW_MS - (Date.now() - new Date(recentAudit.generatedAt).getTime())) / 1000
        )
      );
      throw new AppError(
        `An audit for this property was generated ${secondsAgo}s ago. Please wait ${waitSeconds}s before generating another.`,
        429,
        {
          error: 'DUPLICATE_AUDIT_REQUEST',
          retryAfterSeconds: waitSeconds,
          lastAuditId: recentAudit._id,
        }
      );
    }

    const property = await Property.findById(propertyId);
    if (!property) {
      throw new AppError('Property not found.', 404);
    }

  const readiness = calculateDocumentReadiness(property.documents);
  const propertyReadiness = assessPropertyReadiness(property, { hasAudit: true });
  const unknownDocumentKeys = new Set(
    readiness.unknownStatuses.map(({ document }) => document)
  );
  const documentStatuses = Object.fromEntries(
    Object.entries(readiness.documentStatuses).map(([document, status]) => [
      document,
      unknownDocumentKeys.has(document) ? 'unknown' : status,
    ])
  );
  const documentStatusCounts = Object.values(documentStatuses).reduce(
    (counts, status) => ({ ...counts, [status]: (counts[status] || 0) + 1 }),
    { verified: 0, pending: 0, missing: 0, unknown: 0 }
  );
  const missingItems = Object.entries(documentStatuses)
    .filter(([, status]) => status === 'missing')
    .map(([document]) => DOCUMENT_LABELS[document]);
  const readinessSourceSnapshot = createReadinessSourceSnapshot(property);
  const readinessFingerprint = createReadinessFingerprint(readinessSourceSnapshot);
  const documentCompleteness = readiness.documentCompleteness;
  const riskLevel = classifyAuditRisk(documentCompleteness);
  // This is a readiness-based estimate, not a statistically validated sale probability.
  const estimatedSuccessRate = documentCompleteness;

  const narrativeFacts = {
    propertyName: property.name,
    propertyType: property.type,
    location: property.location,
    listingStatus: property.status,
    suitableFor: property.suitableFor,
    documentStatuses,
    documentStatusCounts,
    verifiedList: readiness.verifiedList,
    pendingItems: readiness.pendingItems,
    missingItems,
    unknownStatuses: readiness.unknownStatuses,
    readinessClassification: propertyReadiness.classification,
    readinessClassificationLabel: propertyReadiness.label,
    readinessIsReadyForPresentation: propertyReadiness.isReadyForPresentation,
    readinessCriticalIssues: propertyReadiness.criticalIssues,
    readinessPendingItems: propertyReadiness.pendingItems,
    readinessNonCriticalIssues: propertyReadiness.nonCriticalIssues,
    readinessSourceSnapshot,
    readinessFingerprint,
    documentCompleteness,
    estimatedSuccessRate,
    riskLevel,
  };

  // 4. Request and validate the AI narrative. Deterministic facts remain authoritative.
  let summary;
  let recommendation;
  let narrativeOrigin = 'AI_GENERATED';
  let narrativeFallbackReason = null;
  let narrativeValidationRule = null;
  try {
    ({ summary, recommendation } = await generateComplianceInsights(narrativeFacts));
  } catch (error) {
    ({ summary, recommendation } = createDeterministicFallbackNarrative(narrativeFacts));
    narrativeOrigin = 'SYSTEM_FALLBACK';
    narrativeFallbackReason = error?.code === 'AI_CONTRADICTORY_RESPONSE'
      ? 'AI_CONTRADICTORY_RESPONSE'
      : error?.code === 'AI_INVALID_RESPONSE'
      ? 'AI_INVALID_RESPONSE'
      : 'AI_UNAVAILABLE';
    narrativeValidationRule = getAiFailureDiagnostics(error).validationRule;
    logComplianceNarrativeFallback({
      propertyId: property._id,
      fallbackReason: narrativeFallbackReason,
      error,
    });
  }

  // 5. Save complete record to MongoDB
  const audit = await Audit.create({
    propertyId: property._id,
    model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    methodologyVersion: AUDIT_METHODOLOGY_VERSION,
    documentWeights: DOCUMENT_WEIGHTS,
    documentStatuses: readiness.documentStatuses,
    documentCompleteness,
    complianceScore: documentCompleteness,
    estimatedSuccessRate,
    potentialSuccessRate: documentCompleteness,
    riskLevel,
    verifiedDocuments: readiness.verifiedList.length,
    totalDocuments: Object.keys(DOCUMENT_WEIGHTS).length,
    pendingItems: readiness.pendingItems,
    missingItems: readiness.missingItems,
    unknownStatuses: readiness.unknownStatuses,
    readinessSourceSnapshot,
    readinessFingerprint,
    readinessClassification: propertyReadiness.classification,
    readinessClassificationLabel: propertyReadiness.label,
    readinessIsReadyForPresentation: propertyReadiness.isReadyForPresentation,
    readinessCriticalIssues: propertyReadiness.criticalIssues,
    readinessPendingItems: propertyReadiness.pendingItems,
    readinessNonCriticalIssues: propertyReadiness.nonCriticalIssues,
    summary,
    recommendation,
    narrativeOrigin,
    narrativeFallbackReason,
    narrativeValidationRule,
    createdBy: adminUserId,
  });

  return audit;
  } finally {
    inFlightAuditGenerations.delete(lockKey);
  }
}

export async function getAuditHistory(propertyId) {
  const property = await Property.findById(propertyId);
  const audits = await Audit.find({ propertyId }).sort({ generatedAt: -1 });

  if (!property && audits.length === 0) {
    throw new AppError('Property not found.', 404);
  }

  return audits.map((audit) => ({
    ...(typeof audit.toObject === 'function' ? audit.toObject() : audit),
    ...compareReadinessFreshness(audit, property),
  }));
}
