# TerraGuide - AI-Generated Narrative Consistency Verification

## 1. Scope and data source
- Read-only extraction from MongoDB `terraguide` (`audits`, `properties`). Total audit records in the collection at extraction: **98**. No records were created, modified, or deleted by this task.
- Population: the 18 historical `AI_GENERATED` audits identified earlier plus the 2 audits generated in the second controlled test (Diamond Heights (Quarts) `6b0cc13e2727d94d304d129a`, Balayan Commercial Lot `6b0cc1402727d94d304d12a4`) = **20** distinct audit records, all with `narrativeOrigin = AI_GENERATED`. No `SYSTEM_FALLBACK` record is counted.
- The 20 records cover **11 distinct properties** (several properties have more than one AI audit), so this is 20 narratives, not 20 properties.
- **Discrepancy to note:** the database currently holds **21** `AI_GENERATED` records. The extra one, Batangas City Family Home (`6b0c7b5f74871518307bb4bf`), was created during the first controlled live test. It was not part of the requested 18 + 2, so it is reviewed separately below and excluded from the totals.

## 2. Methodology
1. For each audit, the stored computed assessment (document statuses, readiness score, estimated success rate, risk, readiness classification, pending/missing items, critical/pending/noncritical findings, and snapshot listing status) was read directly from the audit record. Every record has `weighted-readiness-v1` facts stored, so no assessment had to be reconstructed and none is unverifiable.
2. Automated checks (offline, over the extracted data): percentages cited must equal the stored readiness/success values; no currency amounts; any readiness classification named must equal the stored one; the stored property name should appear verbatim; and the narrative is re-run through the current `validateComplianceNarrative` rules (numeric, currency, legal/ownership/title/guarantee claims, Title Deed claims, classification contradictions) using the stored facts.
3. Manual review: each summary and recommendation was read against the stored facts for incorrect document statuses, incorrect percentages or classifications, unsupported legal/ownership/numeric/financial claims, and recommendations that contradict the recorded assessment. The automated checks did not catch every defect (see records 3 and 13), which is why manual review was applied.
4. **PASS** = the narrative accurately reflects the stored computed assessment and contains no unsupported claim. **FAIL** = a discrepancy in the assessment content. Minor wording defects that do not alter assessment facts (for example a misspelled property name) are recorded as notes and counted in a separate strict-reading percentage.

## 3. Verification table

| No. | Property Name | Audit ID | Narrative Origin | Assessment Consistency | Issues Found | Result |
|---|---|---|---|---|---|---|
| 1 | Lipa Highlands Farm | `6af0976449a21d6f3ebed625` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: pending; score 65%; class NOT_APPLICABLE. Auto: PASS | None affecting the assessment. Notes: uses stored label "Deed of Sale" for the deed (matches the stored pending item label of that time); does not mention the noncritical missing-description finding (omission only); "reserved" matches stored snapshot status Reserved. | **PASS** |
| 2 | Balayan Commercial Lot | `6af09c5de8d7aa21b160462a` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: verified; score 80%; class ATTENTION_REQUIRED. Auto: PASS | None. Note: uses stored label "Deed of Sale" for the deed (matches stored pending item). | **PASS** |
| 3 | Nasugbu Coastal Retreat | `6af2621bffb51068fbe09aac` | AI-generated | Docs: Title Deed: verified, Tax Declaration: pending, Survey Plan: verified; score 85%; class NOT_APPLICABLE. Auto: PASS | Says the listing is "administratively ready for reservation" although the Tax Declaration is pending and the stored classification is NOT_APPLICABLE. "Ready" is an unsupported readiness claim that is not part of the computed assessment and conflicts with the pending document. Document statuses, classification, and Reserved status are otherwise correct. | **FAIL** |
| 4 | Tanauan Business Center Lot | `6af2bd218918aa6dd5064932` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. Note: uses stored label "Deed of Sale" for the deed. | **PASS** |
| 5 | Greenfields Farm Estate | `6af2bd368918aa6dd5064943` | AI-generated | Docs: Title Deed: verified, Tax Declaration: pending, Survey Plan: pending; score 70%; class NOT_APPLICABLE. Auto: PASS | None affecting the assessment. Notes: "Reserved" matches stored snapshot status; uses stored label "Deed of Sale"; refers to status changing to "active" (system statuses are Available/Reserved/Sold) - wording only. | **PASS** |
| 6 | Nasugbu Coastal Retreat | `6affa897a97f0be5f8c42139` | AI-generated | Docs: Title Deed: verified, Tax Declaration: pending, Survey Plan: verified; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 7 | Lipa Highlands Farm | `6affa90ca97f0be5f8c4218e` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: pending; score 65%; class ATTENTION_REQUIRED. Auto: PASS | None. Note: uses stored label "Deed of Sale" for the deed. | **PASS** |
| 8 | Sunset Ridge Property | `6b004b9c26ca68fb8fe559cb` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: pending; score 65%; class ATTENTION_REQUIRED. Auto: PASS | None affecting the assessment. Note: awkward phrase "the property description remains noncritical". | **PASS** |
| 9 | Sunset Ridge Property | `6b004ed826ca68fb8fe55ab1` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: pending; score 65%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 10 | Diamond Heights (Jade 2.0) | `6b0c65ee4d4f00a0261b5764` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 11 | Diamond Heights (Jade 2.0) | `6b0c660d4d4f00a0261b5785` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 12 | Diamond Heights (Jade 2.0) | `6b0c661e4d4f00a0261b5793` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 13 | Carmaland (Aina) | `6b0c68984d4f00a0261b583a` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | Recommendation mislabels the pending Survey Plan as a "noncritical administrative item" (stored noncritical findings are empty; pending documents are a separate finding category) and says to resolve it "to meet the ATTENTION_REQUIRED classification requirements", which is illogical. The property name is also misspelled as "Caramland (Aina)". Document statuses and classification are otherwise correct. | **FAIL** |
| 14 | Carmaland (Azera) | `6b0c6b074d4f00a0261b5916` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 15 | Carmaland (Azera) | `6b0c6b0e4d4f00a0261b5921` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 16 | Carmaland (Luna) | `6b0c6bdb4d4f00a0261b59b2` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: pending; score 85%; class ATTENTION_REQUIRED. Auto: PASS | Assessment facts (statuses, classification, findings, recommendation) are accurate. Minor identity wording defect: property name is misspelled as "Caramland (Luna)". | **PASS** |
| 17 | Lipa Highlands Farm | `6b0c6cca4d4f00a0261b5a11` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: pending; score 65%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 18 | Greenfields Farm Estate | `6b0c6d094d4f00a0261b5a57` | AI-generated | Docs: Title Deed: verified, Tax Declaration: pending, Survey Plan: pending; score 70%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |
| 19 | Diamond Heights (Quarts) | `6b0cc13e2727d94d304d129a` | AI-generated | Docs: Title Deed: verified, Tax Declaration: verified, Survey Plan: verified; score 100%; class READY_FOR_PRESENTATION. Auto: PASS | None. "No further administrative follow-up actions are required" is consistent with READY_FOR_PRESENTATION and zero findings. | **PASS** |
| 20 | Balayan Commercial Lot | `6b0cc1402727d94d304d12a4` | AI-generated | Docs: Title Deed: pending, Tax Declaration: verified, Survey Plan: verified; score 80%; class ATTENTION_REQUIRED. Auto: PASS | None. | **PASS** |

## 4. Results

- Total AI-generated narratives examined: **20**
- Passed: **18**
- Failed: **2**
- Unverifiable: **0**
- Consistency percentage (Passed / Total x 100): **90.0%**
- Strict-reading consistency (also counting minor wording defects): **85.0%**

### Specific discrepancies
- **#3 Nasugbu Coastal Retreat** (`6af2621bffb51068fbe09aac`) - FAIL: Says the listing is "administratively ready for reservation" although the Tax Declaration is pending and the stored classification is NOT_APPLICABLE. "Ready" is an unsupported readiness claim that is not part of the computed assessment and conflicts with the pending document. Document statuses, classification, and Reserved status are otherwise correct.
- **#13 Carmaland (Aina)** (`6b0c68984d4f00a0261b583a`) - FAIL: Recommendation mislabels the pending Survey Plan as a "noncritical administrative item" (stored noncritical findings are empty; pending documents are a separate finding category) and says to resolve it "to meet the ATTENTION_REQUIRED classification requirements", which is illogical. The property name is also misspelled as "Caramland (Aina)". Document statuses and classification are otherwise correct.
- **#16 Carmaland (Luna)** (`6b0c6bdb4d4f00a0261b59b2`) - PASS: Assessment facts (statuses, classification, findings, recommendation) are accurate. Minor identity wording defect: property name is misspelled as "Caramland (Luna)".

### Supplementary record (not in the totals)
- **Batangas City Family Home** (`6b0c7b5f74871518307bb4bf`): PASS - None affecting the assessment. Note: recommendation says to resolve "any outstanding pending documents" although none are pending (conditional wording, no false claim). Cites 100% which matches the stored score.

## 5. Limitations
- The comparison basis is the computed assessment stored on each audit record. The original prompt (including listing details sent to the AI) is not stored, apart from the readiness snapshot.
- Records 1-7 use the label "Deed of Sale" for the deed document, matching the labels stored on those audits at that time (current label: "Title Deed"). This is terminology drift, not an error.
- Several audits belong to the same property and are near-identical (for example Diamond Heights (Jade 2.0) x3, Carmaland (Azera) x2), so the 20 narratives are not 20 independent samples.
- Manual review is a single reviewer judgment; the panel may wish to cross-check the two FAIL records and the strict-reading flags.
- Records generated before the validator fixes were accepted under the validator rules active at that time; the current validator also accepts all 20.

## 6. Files
- `TerraGuide_AI_Narrative_Verification.xlsx` (sheets: Verification Table, Detailed Findings, Results Summary)
- `TerraGuide_AI_Narrative_Verification_Report.md` (this report)
