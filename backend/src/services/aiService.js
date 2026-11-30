/**
 * AI SERVICE USING NVIDIA NIM (NEMOTRON 3.5 LIGHTNING 30B A3B)
 *
 * Replaces Google Gemini SDK calls with direct NVIDIA NIM API requests.
 * Exposes both generateComplianceInsights and generatePortfolioNarrative
 * to support Phase 6 AI Compliance Audits and the BI Analytics Dashboard.
 */

import { releaseAiUsage, reserveAiUsage } from './aiUsageService.js';

/**
 * Generates compliance findings and predictive recommendations for a single property listing.
 */
export async function generateComplianceInsights(facts) {
  const apiKey = process.env.NVIDIA_API_KEY;

  if (!apiKey) {
    throw createAiDiagnosticError(
      'NVIDIA AI configuration is unavailable.',
      { code: 'AI_CONFIGURATION_ERROR', category: 'configuration' }
    );
  }

  // Central AI control — checks TerraGuide's daily quota and RPM safety
  // limit atomically, and throws before NVIDIA is ever called if either
  // is exhausted. Shared by all three AI features, see aiUsageService.js.
  try {
    await reserveAiUsage('compliance');
  } catch (error) {
    throw decorateUsageError(error);
  }

  const prompt = buildCompliancePrompt(facts);
  const rawText = await callNvidiaModel(apiKey, prompt);

  let parsed;
  try {
    parsed = parseJsonResponse(rawText);
  } catch (err) {
    throw createNarrativeValidationError('AI response was not valid JSON.', 'JSON_OBJECT', 'AI_INVALID_RESPONSE', 'json');
  }

  return validateComplianceNarrative(parsed, facts);
}

/**
 * Generates an executive business intelligence narrative for the entire property portfolio.
 */
export async function generatePortfolioNarrative(snapshot) {
  const apiKey = process.env.NVIDIA_API_KEY;

  if (!apiKey) {
    throw createAiDiagnosticError(
      'NVIDIA AI configuration is unavailable.',
      { code: 'AI_CONFIGURATION_ERROR', category: 'configuration' }
    );
  }

  let reservation;
  try {
    reservation = await reserveAiUsage('portfolio');
    const prompt = buildPortfolioPrompt(snapshot);
    const rawText = await callNvidiaModel(apiKey, prompt, { timeoutMs: 30_000 });

    let parsed;
    try {
      parsed = parseJsonResponse(rawText);
    } catch (error) {
      throw createNarrativeValidationError('AI Portfolio response was not valid JSON.', 'PORTFOLIO_JSON_OBJECT', 'AI_INVALID_RESPONSE', 'json');
    }

    validatePortfolioNarrative(parsed);
    return parsed;
  } catch (error) {
    if (reservation) {
      try {
        await releaseAiUsage(reservation);
      } catch (releaseError) {
        console.warn('[AI Portfolio] Could not release failed request usage reservation.');
      }
    }
    throw error;
  }
}

export function validatePortfolioNarrative(parsed) {
  const requiredFields = [
    'portfolioHealth',
    'marketTrends',
    'buyerBehavior',
    'topPerformingCategories',
    'risks',
    'recommendations',
  ];
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw createNarrativeValidationError('AI Portfolio response must be a JSON object.', 'PORTFOLIO_RESPONSE_OBJECT');
  }

  for (const field of requiredFields) {
    if (typeof parsed[field] !== 'string' || !parsed[field].trim()) {
      throw createNarrativeValidationError(
        `AI Portfolio response must contain a non-empty "${field}" string.`,
        `PORTFOLIO_${field.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`
      );
    }
  }
  return parsed;
}

/**
 * Helper function to call NVIDIA NIM API and extract clean JSON
 */
export async function callNvidiaModel(apiKey, prompt, { timeoutMs } = {}) {
  const url = 'https://integrate.api.nvidia.com/v1/chat/completions';

  const payload = {
    model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    messages: [
      {
        role: 'system',
        content:
          'You are an expert real estate compliance and analytics assistant. You MUST return ONLY a valid JSON object without markdown formatting or conversational filler.',
      },
      {
        role: 'user',
        content: prompt,
      },
    ],
    temperature: 0.1, // Low temperature for factual consistency
    max_tokens: 700,
    response_format: { type: 'json_object' },
    chat_template_kwargs: { enable_thinking: false },
  };

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      ...(Number.isFinite(timeoutMs) ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
    });
  } catch (error) {
    const isTimeout = error?.name === 'AbortError' || error?.name === 'TimeoutError' || /timeout/i.test(error?.message || '');
    throw createAiDiagnosticError(
      isTimeout ? 'NVIDIA request timed out.' : 'NVIDIA request could not be completed.',
      { code: isTimeout ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR', category: isTimeout ? 'timeout' : 'network' }
    );
  }

  if (!response.ok) {
    throw createAiDiagnosticError(
      `NVIDIA provider returned HTTP ${response.status}.`,
      { code: 'AI_PROVIDER_ERROR', category: 'provider', providerStatus: response.status }
    );
  }

  const data = await response.json();
  const message = data?.choices?.[0]?.message;
  const rawContent = message?.content ?? message?.reasoning_content;

  const normalizedContent = Array.isArray(rawContent)
    ? rawContent
        .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
        .join('')
    : rawContent;

  if (typeof normalizedContent !== 'string' || !normalizedContent.trim()) {
    throw createAiDiagnosticError(
      'NVIDIA response contained no usable narrative content.',
      { code: 'AI_INVALID_RESPONSE', category: 'json', validationRule: 'RESPONSE_CONTENT' }
    );
  }

  let responseText = normalizedContent.trim();

  // Strip markdown code block wrappers if included by the LLM
  if (responseText.startsWith('```json')) {
    responseText = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
  } else if (responseText.startsWith('```')) {
    responseText = responseText.replace(/```/g, '').trim();
  }

  return responseText;
}

export function parseJsonResponse(rawText) {
  const text = rawText.trim();
  const parsed = JSON.parse(text);
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error('AI response did not contain a JSON object.');
  }
  return parsed;
}

const AI_DIAGNOSTIC_CATEGORIES = new Set([
  'configuration',
  'usage_limit',
  'usage_reservation',
  'provider',
  'network',
  'timeout',
  'json',
  'validation',
  'unknown',
]);

function createAiDiagnosticError(message, {
  code = 'AI_UNAVAILABLE',
  category = 'unknown',
  providerStatus = null,
  validationRule = null,
} = {}) {
  const error = new Error(message);
  error.code = code;
  error.aiCategory = AI_DIAGNOSTIC_CATEGORIES.has(category) ? category : 'unknown';
  error.providerStatus = Number.isInteger(providerStatus) ? providerStatus : null;
  error.validationRule = validationRule || null;
  error.safeMessage = message;
  return error;
}

function decorateUsageError(error) {
  const isUsageLimit = error?.statusCode === 429 || /usage limit|rate limited/i.test(error?.message || '');
  const category = isUsageLimit ? 'usage_limit' : 'usage_reservation';
  const code = isUsageLimit ? 'AI_USAGE_LIMIT' : 'AI_USAGE_RESERVATION_ERROR';
  return createAiDiagnosticError(
    isUsageLimit ? 'TerraGuide AI usage limit reached.' : 'TerraGuide AI usage reservation failed.',
    { code, category }
  );
}

function createNarrativeValidationError(message, rule, code = 'AI_INVALID_RESPONSE', category = 'validation') {
  const error = createAiDiagnosticError(message, {
    code,
    category,
    validationRule: rule,
  });
  return error;
}

export function getAiFailureDiagnostics(error) {
  const category = AI_DIAGNOSTIC_CATEGORIES.has(error?.aiCategory)
    ? error.aiCategory
    : inferAiErrorCategory(error);
  const providerStatus = Number.isInteger(error?.providerStatus) ? error.providerStatus : null;
  const validationRule = typeof error?.validationRule === 'string' ? error.validationRule : null;
  const safeMessage = typeof error?.safeMessage === 'string'
    ? error.safeMessage
    : category === 'usage_limit'
    ? 'TerraGuide AI usage limit reached.'
    : category === 'usage_reservation'
    ? 'TerraGuide AI usage reservation failed.'
    : 'AI narrative generation failed.';

  return {
    errorCategory: category,
    providerStatus,
    validationRule,
    message: sanitizeDiagnosticMessage(safeMessage),
  };
}

function inferAiErrorCategory(error) {
  if (error?.statusCode === 429 && /usage limit|rate limited/i.test(error?.message || '')) {
    return 'usage_limit';
  }
  if (/usage reservation|reservation failed/i.test(error?.message || '')) {
    return 'usage_reservation';
  }
  return 'unknown';
}

function sanitizeDiagnosticMessage(message) {
  return message
    .replace(/Bearer\s+[^\s]+/gi, 'Bearer [redacted]')
    .replace(/(?:api[_-]?key|authorization|nvidia_api_key)\s*[:=]\s*[^\s,;]+/gi, '[redacted]')
    .replace(/https?:\/\/[^\s]+/gi, '[redacted-url]')
    .slice(0, 240);
}

export function logComplianceNarrativeFallback({ propertyId, fallbackReason, error, logger = console }) {
  const diagnostics = getAiFailureDiagnostics(error);
  const event = {
    event: 'compliance_narrative_fallback',
    fallbackReason,
    errorCategory: diagnostics.errorCategory,
    providerStatus: diagnostics.providerStatus,
    validationRule: diagnostics.validationRule,
    message: diagnostics.message,
    timestamp: new Date().toISOString(),
    propertyId: propertyId ? String(propertyId) : null,
  };

  try {
    logger.warn('[AI Compliance]', event);
  } catch (loggingError) {
    // Diagnostics must never prevent deterministic fallback persistence.
  }
  }

const CURRENCY_CLAIM_PATTERN = /[$₱€£]\s*\d/;
const PROBABILITY_CLAIM_PATTERN = /\b(?:probability|likelihood|chance)\s*(?:is|of|at|:)\s*\d/i;
const PERCENTAGE_TOKEN_PATTERN = /\b(\d+(?:\.\d+)?)\s*%/g;
const SUCCESS_RATE_NUMBER_PATTERN = /\bsuccess rate\s*(?:is|of|at|:)\s*(\d+(?:\.\d+)?)\b/gi;

const UNSUPPORTED_LEGAL_CLAIM_PATTERNS = [
  /\blegally compliant\b/i,
  /\blegal clearance\b/i,
  /\bownership\s+(?:is\s+|has\s+been\s+)?(?:verified|confirmed|established)\b/i,
  /\btitle\s+(?:is\s+|has\s+been\s+)?(?:valid|clear|verified|confirmed)\b/i,
  /\b(?:valid|clear)\s+title\b/i,
  /\bguaranteed\s+(?:sale|transaction|success)\b/i,
  /\bguaranteed\s+to\s+(?:sell|succeed)\b/i,
  /\bwill\s+(?:sell|succeed)\b/i,
  /\bguarantees?\s+(?:a\s+)?(?:sale|transaction|successful)\b/i,
];

const TITLE_DEED_VERIFIED_CLAIM_PATTERNS = [
  /\btitle\s+deed\s+(?:document\s+|status\s+)?(?:is|has\s+been)\s+verified\b/i,
  /\bverified\s+title\s+deed\b/i,
];

// Clause-level context helpers. The clause is the text before a match, cut at
// sentence punctuation, commas, and coordinating words so that a negator or
// conditional earlier in the sentence cannot excuse a separate later claim.
const CLAUSE_BOUNDARY_PATTERN = /[.!?;:,\n]|\b(?:and|but|however|although|though|yet|while|whereas)\b/i;
const NEGATION_PATTERN = /\b(?:not|no|never|cannot|without|neither|nor|nothing|none)\b|n't\b/i;
const CONDITIONAL_OR_FUTURE_PATTERN =
  /\b(?:until|before|once|unless|if|when|after|prior|must|should|ensure|ensures|ensuring|confirm|need|needs|needed|require|requires|required|so\s+that|make\s+sure)\b/i;

function getContextBefore(text, index, wordCount) {
  const parts = text.slice(0, index).split(CLAUSE_BOUNDARY_PATTERN);
  const clause = parts[parts.length - 1] ?? '';
  return clause.trim().split(/\s+/).slice(-wordCount).join(' ');
}

function hasAffirmativeMatch(text, patterns, { isExcused }) {
  return patterns.some((pattern) => {
    const globalPattern = new RegExp(pattern.source, 'gi');
    for (const match of text.matchAll(globalPattern)) {
      if (!isExcused(getContextBefore(text, match.index, 6))) {
        return true;
      }
    }
    return false;
  });
}

function getAllowedBackendPercentages(facts = {}) {
  const allowed = new Set();
  for (const value of [facts.documentCompleteness, facts.estimatedSuccessRate]) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      allowed.add(value);
    }
  }
  return allowed;
}

function hasUnsupportedCurrencyClaim(text) {
  return CURRENCY_CLAIM_PATTERN.test(text);
}

function hasUnsupportedNumericClaim(text, facts = {}) {
  if (PROBABILITY_CLAIM_PATTERN.test(text)) {
    return true;
  }

  const allowedPercentages = getAllowedBackendPercentages(facts);

  for (const match of text.matchAll(PERCENTAGE_TOKEN_PATTERN)) {
    const numericValue = Number(match[1]);
    if (!allowedPercentages.has(numericValue)) {
      return true;
    }
  }

  for (const match of text.matchAll(SUCCESS_RATE_NUMBER_PATTERN)) {
    const numericValue = Number(match[1]);
    const allowedSuccessRate =
      typeof facts.estimatedSuccessRate === 'number' && Number.isFinite(facts.estimatedSuccessRate)
        ? facts.estimatedSuccessRate
        : null;
    if (allowedSuccessRate === null || numericValue !== allowedSuccessRate) {
      return true;
    }
  }

  return false;
}

function hasUnsupportedLegalClaim(text) {
  return hasAffirmativeMatch(text, UNSUPPORTED_LEGAL_CLAIM_PATTERNS, {
    isExcused: (context) => NEGATION_PATTERN.test(context),
  });
}

function hasUnverifiedTitleDeedClaim(text, facts = {}) {
  if (facts?.documentStatuses?.deed === 'verified') {
    return false;
  }
  return hasAffirmativeMatch(text, TITLE_DEED_VERIFIED_CLAIM_PATTERNS, {
    isExcused: (context) =>
      NEGATION_PATTERN.test(context) || CONDITIONAL_OR_FUTURE_PATTERN.test(context),
  });
}

function classifyUnsupportedClaim(text, facts = {}) {
  if (hasUnsupportedCurrencyClaim(text)) {
    return {
      rule: 'UNSUPPORTED_CURRENCY_CLAIM',
      message: 'AI response contained an unsupported currency amount.',
    };
  }
  if (hasUnsupportedNumericClaim(text, facts)) {
    return {
      rule: 'UNSUPPORTED_NUMERIC_CLAIM',
      message: 'AI response contained an unsupported numerical or percentage claim.',
    };
  }
  if (hasUnsupportedLegalClaim(text)) {
    return {
      rule: 'UNSUPPORTED_LEGAL_CLAIM',
      message: 'AI response contained an unsupported legal, ownership, title-validity, or transaction-guarantee claim.',
    };
  }
  if (hasUnverifiedTitleDeedClaim(text, facts)) {
    return {
      rule: 'UNVERIFIED_TITLE_DEED_CLAIM',
      message: 'AI response claimed Title Deed is verified when the recorded deed status is not verified.',
    };
  }
  return null;
}

function hasUnsupportedClaim(text, facts = {}) {
  return classifyUnsupportedClaim(text, facts) !== null;
}

function hasAllCompleteClaim(text) {
  return /\b(?:all|every|each)\s+(?:required\s+)?(?:documents?|requirements?|items?)\b[^.?!]{0,80}\b(?:verified|complete|satisfied|cleared)\b/i.test(text);
}

function hasPositiveProcessingRecommendation(text) {
  return /\b(?:recommend(?:s|ed)?|should|safe\s+to|ready\s+to)\b[^.?!]{0,80}\b(?:proceed|approve|publish|process|list)\b/i.test(text);
}

function hasReadinessFailureClaim(text) {
  return /\b(?:not\s+ready|failed\s+(?:the\s+)?readiness|unresolved\s+critical|critical\s+(?:issues?|findings?)\s+(?:remain|exist|are\s+present))\b/i.test(text);
}

function hasNoFollowUpClaim(text) {
  return /\b(?:no\s+(?:further|additional)\s+(?:action|follow[- ]?up|review)|nothing\s+further\s+(?:is\s+)?needed|no\s+follow[- ]?up\s+necessary)\b/i.test(text);
}

/**
 * Validates an AI compliance narrative against backend-owned readiness facts.
 * Throws an error marked AI_INVALID_RESPONSE when the narrative is unsafe.
 */
export function validateComplianceNarrative(parsed, facts) {
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw createNarrativeValidationError('AI response must be a JSON object.', 'RESPONSE_OBJECT');
  }

  const unexpectedFields = Object.keys(parsed).filter(
    (field) => !['summary', 'recommendation'].includes(field)
  );
  if (unexpectedFields.length > 0) {
    throw createNarrativeValidationError('AI response contained unexpected fields.', 'EXPECTED_FIELDS');
  }

  if (
    typeof parsed.summary !== 'string' ||
    typeof parsed.recommendation !== 'string' ||
    !parsed.summary.trim() ||
    !parsed.recommendation.trim() ||
    parsed.summary.length > 2000 ||
    parsed.recommendation.length > 2000
  ) {
    throw createNarrativeValidationError('AI response must contain non-empty summary and recommendation strings under 2,000 characters.', 'REQUIRED_NARRATIVE_FIELDS');
  }

  const summary = parsed.summary.trim();
  const recommendation = parsed.recommendation.trim();
  const combined = `${summary} ${recommendation}`;
  const classification = facts.readinessClassification || 'NOT_YET_ASSESSED';
  const hasPendingFindings = (facts.pendingItems?.length || 0) > 0 || (facts.readinessPendingItems?.length || 0) > 0;
  const hasNonCriticalFindings = (facts.readinessNonCriticalIssues?.length || 0) > 0;
  const hasCriticalFindings = (facts.readinessCriticalIssues?.length || 0) > 0;

  const unsupportedClaim = classifyUnsupportedClaim(combined, facts);
  if (unsupportedClaim) {
    throw createNarrativeValidationError(unsupportedClaim.message, unsupportedClaim.rule);
  }

  if (classification === 'READY_FOR_PRESENTATION' && hasReadinessFailureClaim(combined)) {
    throw createNarrativeValidationError('AI response contradicted READY_FOR_PRESENTATION.', 'READY_CLASSIFICATION_CONTRADICTION', 'AI_CONTRADICTORY_RESPONSE');
  }

  if (
    classification === 'ATTENTION_REQUIRED' &&
    (hasAllCompleteClaim(combined) || hasNoFollowUpClaim(recommendation)) &&
    (hasPendingFindings || hasNonCriticalFindings)
  ) {
    throw createNarrativeValidationError('AI response contradicted ATTENTION_REQUIRED findings.', 'ATTENTION_CLASSIFICATION_CONTRADICTION', 'AI_CONTRADICTORY_RESPONSE');
  }

  if (classification === 'HOLD_FOR_REVIEW') {
    if (hasPositiveProcessingRecommendation(recommendation)) {
      throw createNarrativeValidationError('AI response recommended processing despite HOLD_FOR_REVIEW.', 'HOLD_PROCESSING_RECOMMENDATION', 'AI_CONTRADICTORY_RESPONSE');
    }
    if (hasCriticalFindings && !/\b(?:hold|address|resolve|review|before\s+proceeding|do\s+not\s+proceed|not\s+proceed|until)\b/i.test(recommendation)) {
      throw createNarrativeValidationError('AI response did not require critical findings to be addressed before proceeding.', 'HOLD_MISSING_REVIEW_DIRECTION', 'AI_CONTRADICTORY_RESPONSE');
    }
  }

  if (classification === 'NOT_APPLICABLE' && hasPositiveProcessingRecommendation(recommendation)) {
    throw createNarrativeValidationError('AI response recommended processing a NOT_APPLICABLE property.', 'NOT_APPLICABLE_PROCESSING_RECOMMENDATION', 'AI_CONTRADICTORY_RESPONSE');
  }

  if (
    classification === 'NOT_YET_ASSESSED' &&
    /\b(?:passed|failed|ready\s+for\s+presentation|assessment\s+(?:shows|confirms))\b/i.test(combined)
  ) {
    throw createNarrativeValidationError('AI response made an unsupported completed-assessment claim.', 'NOT_YET_ASSESSED_COMPLETION_CLAIM', 'AI_CONTRADICTORY_RESPONSE');
  }

  return { summary, recommendation };
}

function formatFallbackFindings(findings) {
  if (!findings || findings.length === 0) return 'None recorded.';
  return findings.map((finding) => `${finding.code}: ${finding.message}`).join(' ');
}

function formatFallbackDocumentStatuses(documentStatuses) {
  const entries = Object.entries(documentStatuses || {});
  if (entries.length === 0) return 'No document status snapshot was supplied.';
  return entries.map(([document, status]) => `${document}: ${status}`).join(', ');
}

const NONCRITICAL_ACTION_PHRASES = {
  MISSING_PROPERTY_IMAGES: 'upload the missing property images',
  MISSING_PROPERTY_DESCRIPTION: 'add the missing property description',
  MISSING_SUITABLE_FOR: 'specify suitable-use information',
  MISSING_PROPERTY_OWNER: 'add the property owner information',
  MISSING_PROPERTY_LOT_SIZE: 'provide the property lot size',
};

function formatSpecificNonCriticalAction(findings) {
  if (!findings || findings.length === 0) return '';
  const actions = findings.map(
    (finding) => NONCRITICAL_ACTION_PHRASES[finding.code] || finding.message.replace(/\.$/, '').toLowerCase()
  );
  const joined =
    actions.length === 1
      ? actions[0]
      : actions.length === 2
      ? `${actions[0]} and ${actions[1]}`
      : `${actions.slice(0, -1).join(', ')}, and ${actions[actions.length - 1]}`;
  return `${joined[0].toUpperCase()}${joined.slice(1)} and complete the listing information before proceeding with listing presentation.`;
}

/**
 * Generates a deterministic narrative when AI is unavailable or rejected.
 * It uses only the already-calculated backend facts and creates no metrics.
 */
export function createDeterministicFallbackNarrative(facts) {
  const classification = facts.readinessClassification || 'NOT_YET_ASSESSED';
  const label = facts.readinessClassificationLabel || 'Not Yet Assessed';
  const statuses = formatFallbackDocumentStatuses(facts.documentStatuses);
  const critical = formatFallbackFindings(facts.readinessCriticalIssues);
  const pending = formatFallbackFindings(facts.readinessPendingItems);
  const nonCritical = formatFallbackFindings(facts.readinessNonCriticalIssues);
  const hasPending = (facts.readinessPendingItems?.length || 0) > 0;
  const hasNonCritical = (facts.readinessNonCriticalIssues?.length || 0) > 0;
  const statusLine = facts.listingStatus ? ` Listing status: ${facts.listingStatus}.` : '';
  const findingLine = ` Critical findings: ${critical} Pending findings: ${pending} Noncritical findings: ${nonCritical}`;

  const attentionSummaryTail =
    hasPending && hasNonCritical
      ? 'Pending and noncritical findings require administrative follow-up before proceeding.'
      : hasPending
      ? 'Pending document verification findings require administrative follow-up before proceeding.'
      : hasNonCritical
      ? 'All required documents are verified, while noncritical listing-information findings require follow-up before proceeding.'
      : 'Administrative follow-up is required before proceeding.';

  const attentionRecommendation =
    hasPending && hasNonCritical
      ? `Complete the pending readiness findings: ${pending} ${formatSpecificNonCriticalAction(facts.readinessNonCriticalIssues)}`
      : hasPending
      ? `Complete the pending readiness findings: ${pending}`
      : hasNonCritical
      ? formatSpecificNonCriticalAction(facts.readinessNonCriticalIssues)
      : 'No additional administrative follow-up is required.';

  const summaries = {
    READY_FOR_PRESENTATION: `System-generated deterministic assessment: ${label}.${statusLine} Document statuses: ${statuses}${findingLine} The tracked administrative requirements are satisfied. This assessment does not establish legal compliance, ownership, title validity, or transaction success.`,
    ATTENTION_REQUIRED: `System-generated deterministic assessment: ${label}.${statusLine} Document statuses: ${statuses}${findingLine} ${attentionSummaryTail} This assessment does not establish legal compliance, ownership, title validity, or transaction success.`,
    HOLD_FOR_REVIEW: `System-generated deterministic assessment: ${label}.${statusLine} Document statuses: ${statuses}${findingLine} Critical findings require review before further listing or transaction processing. This assessment does not establish legal compliance, ownership, title validity, or transaction success.`,
    NOT_APPLICABLE: `System-generated deterministic assessment: ${label}.${statusLine} Document statuses: ${statuses}${findingLine} This property is not an active listing candidate because its status is Reserved or Sold. This assessment does not establish legal compliance, ownership, title validity, or transaction success.`,
    NOT_YET_ASSESSED: `System-generated deterministic assessment: ${label}.${statusLine} Document statuses: ${statuses}${findingLine} No completed readiness assessment is available. This assessment does not establish legal compliance, ownership, title validity, or transaction success.`,
  };

  const recommendations = {
    READY_FOR_PRESENTATION: 'No unresolved deterministic readiness findings were recorded for administrative follow-up.',
    ATTENTION_REQUIRED: attentionRecommendation,
    HOLD_FOR_REVIEW: `Hold further listing or transaction processing until the critical findings are addressed and reviewed: ${critical}`,
    NOT_APPLICABLE: 'Do not initiate a new active listing transaction for this Reserved or Sold property.',
    NOT_YET_ASSESSED: 'Complete a readiness assessment before treating this property as passed or failed.',
  };

  return {
    summary: summaries[classification] || summaries.NOT_YET_ASSESSED,
    recommendation: recommendations[classification] || recommendations.NOT_YET_ASSESSED,
  };
}

/**
 * Administrative document-readiness narrative prompt. Deterministic metrics
 * are calculated by the backend and are deliberately not generated by AI.
 */
export function buildCompliancePrompt(facts) {
  const verifiedListStr =
    facts.verifiedList && facts.verifiedList.length > 0
      ? facts.verifiedList.join(', ')
      : 'None';

  const missingListStr =
    facts.missingItems && facts.missingItems.length > 0
      ? facts.missingItems.join(', ')
      : 'None';

  const pendingListStr =
    facts.pendingItems && facts.pendingItems.length > 0
      ? facts.pendingItems.join(', ')
      : 'None';

  const unknownStatusStr =
    facts.unknownStatuses && facts.unknownStatuses.length > 0
      ? facts.unknownStatuses
          .map((entry) => `${entry.document} (${entry.receivedStatus ?? 'absent'})`)
          .join(', ')
      : 'None';

  const statusMapStr = Object.entries(facts.documentStatuses || {})
    .map(([document, status]) => `${document}: ${status}`)
    .join(', ') || 'None';
  const statusCounts = facts.documentStatusCounts || {};
  const statusCountsStr = `verified=${statusCounts.verified || 0}, pending=${statusCounts.pending || 0}, missing=${statusCounts.missing || 0}, unknown=${statusCounts.unknown || 0}`;
  const suitableForStr = facts.suitableFor && facts.suitableFor.length > 0
    ? facts.suitableFor.join(', ')
    : 'None recorded';
  const formatFindings = (findings) => findings && findings.length > 0
    ? findings.map((finding) => `${finding.code}: ${finding.message}`).join(' | ')
    : 'None';
  const classification = facts.readinessClassification || 'NOT_YET_ASSESSED';
  const classificationLabel = facts.readinessClassificationLabel || 'Not Yet Assessed';
  const hasPendingDocs = (facts.pendingItems?.length || 0) > 0 || (facts.readinessPendingItems?.length || 0) > 0;
  const hasNonCriticalIssues = (facts.readinessNonCriticalIssues?.length || 0) > 0;

  const attentionInstruction =
    hasPendingDocs && hasNonCriticalIssues
      ? 'Identify the specific outstanding pending documents and noncritical property-information issues listed above. Recommend administrative follow-up for those exact items before proceeding.'
      : hasPendingDocs
      ? 'Identify only the specific outstanding pending documents listed above and recommend verifying them before proceeding.'
      : hasNonCriticalIssues
      ? 'All required documents are verified; do NOT mention pending documents. Address only the specific noncritical listing-information issues listed above (such as missing property images, missing description, or missing suitable-use information) before proceeding with listing presentation.'
      : 'Recommend administrative follow-up only for the specific findings listed above before proceeding.';

  const classificationInstructions = {
    READY_FOR_PRESENTATION:
      'Explain that the tracked administrative requirements are satisfied. Do not claim legal clearance or guaranteed transaction success.',
    ATTENTION_REQUIRED: attentionInstruction,
    HOLD_FOR_REVIEW:
      'Clearly identify the critical findings. Recommend holding further listing or transaction processing until the critical issues are addressed and reviewed.',
    NOT_APPLICABLE:
      'Explain that Reserved or Sold properties are not active listing candidates. Do not recommend proceeding with a new listing transaction.',
    NOT_YET_ASSESSED:
      'Explain that no completed readiness assessment is available. Do not imply that the property passed or failed an assessment.',
  };

  return `You are an expert real estate compliance analyst writing a brief, executive findings report based strictly on these ground truth facts:

PROPERTY FACTS:
- Listing: "${facts.propertyName}" (${facts.propertyType} in ${facts.location})
- Listing status: ${facts.listingStatus || 'Not supplied'}
- Suitable uses / intended use: ${suitableForStr}
- Backend readiness classification: ${classification} (${classificationLabel})
- Ready for presentation: ${facts.readinessIsReadyForPresentation === true ? 'Yes' : 'No'}
- Verified Documents: ${verifiedListStr}
- Pending Documents: ${pendingListStr}
- Missing Documents: ${missingListStr}
- Unknown or absent statuses treated conservatively: ${unknownStatusStr}
- Document status mapping: ${statusMapStr}
- Document status counts: ${statusCountsStr}
- Document Readiness Score (authoritative backend reference): ${facts.documentCompleteness ?? 'Not supplied'}%
- Estimated listing success rate (authoritative backend reference): ${facts.estimatedSuccessRate ?? 'Not supplied'}%
- Risk Level: ${facts.riskLevel || 'High'}
- Critical findings: ${formatFindings(facts.readinessCriticalIssues)}
- Pending readiness findings: ${formatFindings(facts.readinessPendingItems)}
- Noncritical findings: ${formatFindings(facts.readinessNonCriticalIssues)}

INSTRUCTIONS:
1. "summary" (AI Findings):
   - Write 2 concise sentences explaining administrative document readiness and the significance of the supplied findings.
   - State that this review is limited to the supplied document verification statuses and does not establish legal compliance, ownership, title validity, or sale probability.
   - Follow the backend readiness classification exactly. Never override it.

2. "recommendation" (Administrative Recommendation):
   - Write 1-2 concise sentences listing prioritized administrative follow-up actions based strictly on the supplied findings.
   - Never mention pending documents or recommend resolving pending documents when Pending Documents is None and all required documents are verified.
   - Address missing property images, missing descriptions, or other listing-information gaps specifically when they appear in the supplied findings.
   - Classification-specific instruction: ${classificationInstructions[classification] || classificationInstructions.NOT_YET_ASSESSED}

3. ACCURACY AND SCOPE RULES:
   - Use only facts and findings supplied above. Never invent document statuses or property facts.
   - Never claim all documents are verified when any document is pending, missing, or unknown.
   - Mention relevant critical findings and distinguish critical from noncritical findings.
   - Do not invent numerical metrics, currency figures, percentages, market benchmarks, or predicted improvements. If you mention the Document Readiness Score or estimated listing success rate, use only the exact backend percentage supplied above (or omit percentages since they appear in the Fact Matrix).
   - Treat the Document Readiness Score, estimated listing success rate, and risk assessment from the backend as authoritative; do not recalculate or alter them.
   - Refer to the Title Deed document by its recorded verification status (for example, "Title Deed is verified" only when deed is verified); never claim legal title validity, clear title, legal clearance, verified ownership, or guaranteed transaction success.

Respond EXACTLY with this JSON structure and nothing else:
{
  "summary": "...",
  "recommendation": "..."
}`;
}

/**
 * Executive BI Portfolio Prompt for Admin Analytics Dashboard
 */
function buildPortfolioPrompt(snapshot) {
  const { summary, riskCounts, buyerIntelligence, salesPerformance } = snapshot;

  const salesLine =
    salesPerformance && salesPerformance.totalRevenue > 0
      ? `Total realized revenue from Completed transactions: ₱${salesPerformance.totalRevenue.toLocaleString()}. Monthly average: ₱${salesPerformance.monthlyAverage.toLocaleString()}. Simple next-month projection: ₱${salesPerformance.forecastNextMonth.toLocaleString()}${salesPerformance.note ? ` (${salesPerformance.note})` : ''}`
      : 'No completed transactions recorded yet, so there is no sales history.';

  return `You are writing an executive business intelligence report for the administrators of TerraGuide. Write in a professional, confident, advisory tone. Every section should read as a short paragraph (2-4 sentences).

PORTFOLIO FACTS:
- Total properties: ${summary.totalProperties || summary.totalPropertiesCount} (${summary.availableProperties || summary.availablePropertiesCount} Available, ${summary.reservedProperties || summary.reservedPropertiesCount} Reserved, ${summary.soldProperties || summary.soldPropertiesCount} Sold)
- Estimated portfolio value: ₱${summary.estimatedPortfolioValue.toLocaleString()}
- Total registered buyers: ${summary.totalBuyers}
- Average compliance score across ${summary.auditedPropertiesCount} audited properties: ${summary.averageComplianceScore}%
- Compliance pass rate (audited properties with score ≥ 70%): ${summary.averageSuccessRate}%

RISK BREAKDOWN:
- High risk: ${riskCounts.High}
- Medium risk: ${riskCounts.Medium}
- Low risk: ${riskCounts.Low}
- Not yet audited: ${riskCounts.NotAudited}

BUYER PREFERENCES:
- Most requested property type: ${buyerIntelligence.topPreferredType ?? 'No data yet'}
- Most requested location: ${buyerIntelligence.topPreferredLocation ?? 'No data yet'}
- Average stated budget: ₱${buyerIntelligence.averageBudget ? buyerIntelligence.averageBudget.toLocaleString() : '0'}

SALES PERFORMANCE:
${salesLine}

Write exactly these six sections, each 2-4 sentences:
1. "portfolioHealth" — overall assessment of the portfolio's size, status distribution, and value.
2. "marketTrends" — what the sales trend data suggests.
3. "buyerBehavior" — what buyers are actually looking for based on their preferences.
4. "topPerformingCategories" — which property types or segments perform best based on compliance data.
5. "risks" — what the risk breakdown suggests needs attention.
6. "recommendations" — concrete, actionable next steps.

Respond EXACTLY with this JSON structure and nothing else:
{
  "portfolioHealth": "...",
  "marketTrends": "...",
  "buyerBehavior": "...",
  "topPerformingCategories": "...",
  "risks": "...",
  "recommendations": "..."
}`;
}
