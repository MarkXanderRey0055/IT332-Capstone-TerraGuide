import assert from 'node:assert/strict';
import {
  createDeterministicFallbackNarrative,
  parseJsonResponse,
  validateComplianceNarrative,
} from './src/services/aiService.js';

const baseFacts = {
  propertyName: 'Test Property',
  listingStatus: 'Available',
  documentStatuses: { deed: 'verified', tax: 'pending', survey: 'unknown' },
  pendingItems: ['Tax Declaration'],
  readinessPendingItems: [{ code: 'REQUIRED_DOCUMENT_PENDING', message: 'Tax Declaration is pending verification.' }],
  readinessCriticalIssues: [],
  readinessNonCriticalIssues: [{ code: 'MISSING_PROPERTY_DESCRIPTION', message: 'Property description is missing.' }],
};

const validNarratives = {
  READY_FOR_PRESENTATION: {
    summary: 'Tracked administrative requirements are satisfied. This review does not establish legal compliance, ownership, title validity, or sale probability.',
    recommendation: 'No unresolved findings require administrative follow-up.',
  },
  ATTENTION_REQUIRED: {
    summary: 'Pending documents and noncritical property-information issues require administrative attention.',
    recommendation: 'Complete administrative follow-up before proceeding.',
  },
  HOLD_FOR_REVIEW: {
    summary: 'Critical findings require review before further processing.',
    recommendation: 'Hold processing until the critical findings are addressed and reviewed.',
  },
  NOT_APPLICABLE: {
    summary: 'This property is not an active listing candidate because it is Reserved.',
    recommendation: 'Do not proceed with a new active listing transaction.',
  },
  NOT_YET_ASSESSED: {
    summary: 'No completed readiness assessment is available.',
    recommendation: 'Complete a readiness assessment before taking further action.',
  },
};

for (const [classification, narrative] of Object.entries(validNarratives)) {
  assert.deepEqual(
    validateComplianceNarrative(narrative, {
      ...baseFacts,
      readinessClassification: classification,
      readinessCriticalIssues: classification === 'HOLD_FOR_REVIEW'
        ? [{ code: 'REQUIRED_DOCUMENT_MISSING', message: 'Title Deed is missing.' }]
        : baseFacts.readinessCriticalIssues,
      pendingItems: classification === 'ATTENTION_REQUIRED' ? baseFacts.pendingItems : [],
      readinessPendingItems: classification === 'ATTENTION_REQUIRED' ? baseFacts.readinessPendingItems : [],
      readinessNonCriticalIssues: classification === 'ATTENTION_REQUIRED' ? baseFacts.readinessNonCriticalIssues : [],
    }),
    narrative
  );
}

const rejects = [
  [{ summary: '', recommendation: 'Follow up.' }, baseFacts],
  [{ summary: 'ok', recommendation: 42 }, baseFacts],
  [{ summary: 'ok', recommendation: 'ok', extra: true }, baseFacts],
  [{ summary: 'ok', recommendation: 'The rate is 90%.' }, baseFacts],
  [{ summary: 'The title is valid.', recommendation: 'Follow up.' }, baseFacts],
  [
    { summary: 'Critical findings remain.', recommendation: 'We recommend proceeding with publication.' },
    { ...baseFacts, readinessClassification: 'HOLD_FOR_REVIEW', readinessCriticalIssues: [{ code: 'X', message: 'Critical issue.' }] },
  ],
  [
    { summary: 'All requirements are complete.', recommendation: 'No follow-up is necessary.' },
    { ...baseFacts, readinessClassification: 'ATTENTION_REQUIRED' },
  ],
  [
    { summary: 'The property passed the assessment.', recommendation: 'Continue.' },
    { ...baseFacts, readinessClassification: 'NOT_YET_ASSESSED' },
  ],
];

for (const [narrative, facts] of rejects) {
  assert.throws(() => validateComplianceNarrative(narrative, facts));
}

assert.throws(() => parseJsonResponse('not json'));
assert.throws(() => validateComplianceNarrative({ summary: 'x'.repeat(2001), recommendation: 'ok' }, baseFacts));

for (const classification of Object.keys(validNarratives)) {
  const fallback = createDeterministicFallbackNarrative({
    ...baseFacts,
    readinessClassification: classification,
    readinessClassificationLabel: classification,
    readinessCriticalIssues: [{ code: 'CRITICAL', message: 'Critical finding.' }],
  });
  assert.equal(typeof fallback.summary, 'string');
  assert.equal(typeof fallback.recommendation, 'string');
  assert.doesNotMatch(`${fallback.summary} ${fallback.recommendation}`, /\d+%|₱\s*\d/);
}

const notApplicableFallback = createDeterministicFallbackNarrative({
  ...baseFacts,
  listingStatus: 'Sold',
  readinessClassification: 'NOT_APPLICABLE',
  readinessClassificationLabel: 'Not Applicable',
});
assert.match(notApplicableFallback.recommendation, /Do not initiate/);

// --- Regression tests: backend-supplied percentages & Title Deed verification wording ---
const ready100Facts = {
  propertyName: 'Diamond Heights (Quarts)',
  listingStatus: 'Available',
  documentStatuses: { deed: 'verified', tax: 'verified', survey: 'verified' },
  documentCompleteness: 100,
  estimatedSuccessRate: 100,
  readinessClassification: 'READY_FOR_PRESENTATION',
  pendingItems: [],
  readinessPendingItems: [],
  readinessCriticalIssues: [],
  readinessNonCriticalIssues: [],
};

// 1. 100% document readiness property with exact backend percentage and verified Title Deed wording
const ready100Narrative = {
  summary:
    'The property has a 100% Document Readiness Score with Title Deed is verified alongside verified Tax Declaration and Survey Plan records. This review is limited to supplied document statuses and does not establish legal compliance, ownership, title validity, or sale probability.',
  recommendation:
    'Tracked administrative requirements are satisfied; maintain current records ahead of buyer presentation.',
};
assert.deepEqual(validateComplianceNarrative(ready100Narrative, ready100Facts), ready100Narrative);

// 2. Incomplete documents property citing exact backend percentage (85%) and verified Title Deed
const incomplete85Facts = {
  ...baseFacts,
  documentStatuses: { deed: 'verified', tax: 'verified', survey: 'pending' },
  documentCompleteness: 85,
  estimatedSuccessRate: 85,
  readinessClassification: 'ATTENTION_REQUIRED',
  pendingItems: ['Survey Plan'],
  readinessPendingItems: [{ code: 'REQUIRED_DOCUMENT_PENDING', message: 'Survey Plan is pending verification.' }],
};
const incomplete85Narrative = {
  summary:
    'With an 85% Document Readiness Score, Title Deed is verified and Tax Declaration is verified, while Survey Plan remains pending. This check does not establish legal compliance, ownership, title validity, or sale probability.',
  recommendation:
    'Complete Survey Plan verification and add the missing property description before proceeding.',
};
assert.deepEqual(validateComplianceNarrative(incomplete85Narrative, incomplete85Facts), incomplete85Narrative);

// 3. "Title Deed is verified" rejected when deed status is NOT verified (pending / missing / unknown)
for (const deedStatus of ['pending', 'missing', 'unknown']) {
  assert.throws(
    () =>
      validateComplianceNarrative(
        {
          summary: 'Title Deed is verified for this listing. This does not establish legal compliance.',
          recommendation: 'Follow up on remaining documents.',
        },
        {
          ...incomplete85Facts,
          documentStatuses: { deed: deedStatus, tax: 'verified', survey: 'pending' },
        }
      ),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNVERIFIED_TITLE_DEED_CLAIM'
  );
}

// 4. Invented percentages and probability claims rejected with UNSUPPORTED_NUMERIC_CLAIM
const numericRejects = [
  { summary: 'The listing has a 95% readiness score.', recommendation: 'Maintain current records.' },
  { summary: 'There is a 90% chance of closing.', recommendation: 'Maintain current records.' },
  { summary: 'Sale probability is 100% for this listing.', recommendation: 'Maintain current records.' },
  { summary: 'Estimated listing success rate is 75.', recommendation: 'Maintain current records.' },
];
for (const narrative of numericRejects) {
  assert.throws(
    () => validateComplianceNarrative(narrative, ready100Facts),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNSUPPORTED_NUMERIC_CLAIM'
  );
}

// 5. Currency amounts rejected with UNSUPPORTED_CURRENCY_CLAIM
const currencyRejects = [
  { summary: 'Priced at ₱3,500,000 with complete records.', recommendation: 'Maintain current records.' },
  { summary: 'Estimated market value is $120,000.', recommendation: 'Maintain current records.' },
];
for (const narrative of currencyRejects) {
  assert.throws(
    () => validateComplianceNarrative(narrative, ready100Facts),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNSUPPORTED_CURRENCY_CLAIM'
  );
}

// 6. Unsupported legal, ownership, title-validity, and guaranteed-sale claims rejected with UNSUPPORTED_LEGAL_CLAIM
const legalRejects = [
  { summary: 'This property has a clear title.', recommendation: 'Maintain current records.' },
  { summary: 'This property has a valid title.', recommendation: 'Maintain current records.' },
  { summary: 'The title is valid and ready.', recommendation: 'Maintain current records.' },
  { summary: 'The title is verified for legal transfer.', recommendation: 'Maintain current records.' },
  { summary: 'Ownership is verified for this lot.', recommendation: 'Maintain current records.' },
  { summary: 'The listing is legally compliant.', recommendation: 'Maintain current records.' },
  { summary: 'This guarantees a sale to buyers.', recommendation: 'Maintain current records.' },
  { summary: 'The property will sell quickly.', recommendation: 'Maintain current records.' },
];
for (const narrative of legalRejects) {
  assert.throws(
    () => validateComplianceNarrative(narrative, ready100Facts),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNSUPPORTED_LEGAL_CLAIM'
  );
}

// --- Contextual negation (legal) and conditional/future (Title Deed) handling ---
const attentionDeedPendingFacts = {
  ...incomplete85Facts,
  documentStatuses: { deed: 'pending', tax: 'verified', survey: 'verified' },
  documentCompleteness: 70,
  estimatedSuccessRate: 70,
  pendingItems: ['Title Deed'],
  readinessPendingItems: [{ code: 'REQUIRED_DOCUMENT_PENDING', message: 'Title Deed is pending verification.' }],
};

// A. Explicit disclaimers that deny/limit legal conclusions are allowed.
const allowedDisclaimers = [
  'This assessment does not establish legal clearance.',
  'The audit does not confirm title validity.',
  'This result does not verify ownership.',
  'No guarantee of a successful transaction is provided.',
  'This review does not mean the property has legal clearance.',
  'This review does not mean ownership has been verified.',
  'The audit cannot confirm that the title is valid.',
  'Do not treat this as guaranteed sale.',
];
for (const sentence of allowedDisclaimers) {
  const narrative = { summary: sentence, recommendation: 'Maintain current records.' };
  assert.deepEqual(validateComplianceNarrative(narrative, ready100Facts), narrative, sentence);
}

// B. Affirmative legal claims stay rejected, including phrasings near a negator elsewhere.
const affirmativeLegalRejects = [
  'The property has legal clearance.',
  'The title is valid.',
  'Ownership has been verified.',
  'The property is guaranteed to sell.',
  'The title has been confirmed.',
  'No issues were found and the title is valid.',
  'This does not establish risk, but ownership is verified.',
  'The listing is legally compliant.',
];
for (const sentence of affirmativeLegalRejects) {
  assert.throws(
    () => validateComplianceNarrative({ summary: sentence, recommendation: 'Maintain current records.' }, ready100Facts),
    (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNSUPPORTED_LEGAL_CLAIM',
    sentence
  );
}

// C. Conditional / future / instructional Title Deed wording is allowed when deed is not verified.
const allowedDeedInstructions = [
  'Follow up until the Title Deed is verified.',
  'Ensure the Title Deed is verified before listing.',
  'The Title Deed must be verified before proceeding.',
  'Submit the Title Deed for verification.',
  'Once the Title Deed is verified, the listing can be reassessed.',
];
for (const sentence of allowedDeedInstructions) {
  const narrative = { summary: 'Title Deed verification is pending.', recommendation: sentence };
  assert.deepEqual(validateComplianceNarrative(narrative, attentionDeedPendingFacts), narrative, sentence);
}

// D. Affirmative current Title Deed verification is rejected for pending / missing / unknown deeds.
const affirmativeDeedRejects = [
  'The Title Deed is verified.',
  'The Title Deed has been verified.',
  'The verified Title Deed confirms compliance.',
  'Tax Declaration is verified and the Title Deed is verified.',
  'No issues were found and the Title Deed is verified.',
];
for (const deedStatus of ['pending', 'missing', 'unknown']) {
  for (const sentence of affirmativeDeedRejects) {
    assert.throws(
      () =>
        validateComplianceNarrative(
          { summary: sentence, recommendation: 'Follow up on remaining documents.' },
          { ...attentionDeedPendingFacts, documentStatuses: { deed: deedStatus, tax: 'verified', survey: 'verified' } }
        ),
      (err) => err.code === 'AI_INVALID_RESPONSE' && err.validationRule === 'UNVERIFIED_TITLE_DEED_CLAIM',
      `${deedStatus}: ${sentence}`
    );
  }
}

// E. A verified deed still allows accurate verification statements.
for (const sentence of ['The Title Deed is verified.', 'The Title Deed has been verified.', 'The verified Title Deed is on record.']) {
  const narrative = { summary: sentence, recommendation: 'Complete the remaining follow-up before proceeding.' };
  assert.deepEqual(validateComplianceNarrative(narrative, incomplete85Facts), narrative, sentence);
}

// F. Numeric and currency safeguards stay active alongside the new contextual rules.
assert.throws(
  () => validateComplianceNarrative({ summary: 'This does not establish legal clearance and the rate is 91%.', recommendation: 'Maintain current records.' }, ready100Facts),
  (err) => err.validationRule === 'UNSUPPORTED_NUMERIC_CLAIM'
);
assert.throws(
  () => validateComplianceNarrative({ summary: 'This does not establish legal clearance; value ₱1,000,000.', recommendation: 'Maintain current records.' }, ready100Facts),
  (err) => err.validationRule === 'UNSUPPORTED_CURRENCY_CLAIM'
);

// G. Specific recommendation wording for deterministic fallback across 5 finding scenarios
const caseAllVerifiedMissingImages = createDeterministicFallbackNarrative({
  propertyName: 'Sunridge Residences Lot 7',
  listingStatus: 'Available',
  documentStatuses: { deed: 'verified', tax: 'verified', survey: 'verified' },
  readinessClassification: 'ATTENTION_REQUIRED',
  readinessClassificationLabel: 'Attention Required',
  readinessCriticalIssues: [],
  readinessPendingItems: [],
  readinessNonCriticalIssues: [{ code: 'MISSING_PROPERTY_IMAGES', message: 'Property images are missing.' }],
});
assert.match(caseAllVerifiedMissingImages.recommendation, /Upload the missing property images/);
assert.doesNotMatch(caseAllVerifiedMissingImages.recommendation, /pending/i);
assert.doesNotMatch(caseAllVerifiedMissingImages.summary, /Pending and noncritical/i);

const casePendingDeed = createDeterministicFallbackNarrative({
  propertyName: 'Balayan Commercial Lot',
  listingStatus: 'Available',
  documentStatuses: { deed: 'pending', tax: 'verified', survey: 'verified' },
  readinessClassification: 'ATTENTION_REQUIRED',
  readinessClassificationLabel: 'Attention Required',
  readinessCriticalIssues: [],
  readinessPendingItems: [{ code: 'REQUIRED_DOCUMENT_PENDING', message: 'Title Deed is pending verification.' }],
  readinessNonCriticalIssues: [],
});
assert.match(casePendingDeed.recommendation, /Title Deed is pending verification/);
assert.doesNotMatch(casePendingDeed.recommendation, /noncritical/i);

const caseMissingDescription = createDeterministicFallbackNarrative({
  propertyName: 'Batangas City Family Home',
  listingStatus: 'Available',
  documentStatuses: { deed: 'verified', tax: 'verified', survey: 'verified' },
  readinessClassification: 'ATTENTION_REQUIRED',
  readinessClassificationLabel: 'Attention Required',
  readinessCriticalIssues: [],
  readinessPendingItems: [],
  readinessNonCriticalIssues: [{ code: 'MISSING_PROPERTY_DESCRIPTION', message: 'Property description is missing.' }],
});
assert.match(caseMissingDescription.recommendation, /Add the missing property description/);
assert.doesNotMatch(caseMissingDescription.recommendation, /pending/i);

const caseMultipleFindings = createDeterministicFallbackNarrative({
  propertyName: 'Riverside Villa',
  listingStatus: 'Available',
  documentStatuses: { deed: 'pending', tax: 'verified', survey: 'verified' },
  readinessClassification: 'ATTENTION_REQUIRED',
  readinessClassificationLabel: 'Attention Required',
  readinessCriticalIssues: [],
  readinessPendingItems: [{ code: 'REQUIRED_DOCUMENT_PENDING', message: 'Title Deed is pending verification.' }],
  readinessNonCriticalIssues: [
    { code: 'MISSING_PROPERTY_IMAGES', message: 'Property images are missing.' },
    { code: 'MISSING_PROPERTY_DESCRIPTION', message: 'Property description is missing.' },
  ],
});
assert.match(caseMultipleFindings.recommendation, /Title Deed is pending verification/);
assert.match(caseMultipleFindings.recommendation, /Upload the missing property images and add the missing property description/);

const caseNoFindings = createDeterministicFallbackNarrative({
  propertyName: 'Diamond Heights (Quarts)',
  listingStatus: 'Available',
  documentStatuses: { deed: 'verified', tax: 'verified', survey: 'verified' },
  readinessClassification: 'READY_FOR_PRESENTATION',
  readinessClassificationLabel: 'Ready for Presentation',
  readinessCriticalIssues: [],
  readinessPendingItems: [],
  readinessNonCriticalIssues: [],
});
assert.equal(
  caseNoFindings.recommendation,
  'No unresolved deterministic readiness findings were recorded for administrative follow-up.'
);

console.log('AI validation and fallback tests passed.');
