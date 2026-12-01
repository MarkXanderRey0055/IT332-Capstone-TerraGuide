# TerraGuide – Live 20-Property AI Audit Evaluation Report

- **Execution Timestamp (UTC):** `2026-11-30T00:33:14.008Z`
- **Provider / Model:** NVIDIA NIM (`nvidia/nemotron-3.5-lightning-30b-a3b`), 1 live call per property, no retries, no simulation.
- **Database Preservation:** Audits before = **98**, after = **118** (+20 appended; 0 historical records modified or deleted).

## 1. Summary Metrics (Separated by Status)

| Segment | Attempts | `AI_GENERATED` | `SYSTEM_FALLBACK` | AI Generation Success Rate | AI Narratives Evaluated | Passed Consistency | Narrative Consistency Rate |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Available Properties** | 19 | 17 | 2 | **89.5%** | 17 | 17 | **100.0%** |
| **Sold Property (`NOT_APPLICABLE`, Separate)** | 1 | 1 | 0 | **100.0%** | 1 | 1 | **100.0%** |
| **Overall Total** | **20** | **18** | **2** | **90.0%** | **18** | **18** | **100.0%** |

> **Strict-reading note:** 2 `AI_GENERATED` narratives (#5 Carmaland (Azera) and #7 Carmaland (Luna)) had accurate assessment facts but misspelled `"Carmaland"` as `"Caramland"`. Under a strict wording check, consistency is **16 / 18 (88.9%)** overall and **15 / 17 (88.2%)** for Available listings.

## 2. All 20 Live Attempts

| # | Property Name | Status | Score | Class | Audit ID | Origin | Fallback / Rule | Consistency |
|---:|---|---|---:|---|---|---|---|---|
| 1 | Balayan Commercial Lot | Available | 80% | `ATTENTION_REQUIRED` | `6b0cc42ad040c6e2f261e1e8` | `AI_GENERATED` | — | **PASS** |
| 2 | Batangas City Family Home | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc42cd040c6e2f261e1ef` | `AI_GENERATED` | — | **PASS** |
| 3 | Calaca Industrial Land | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc42dd040c6e2f261e1f6` | `SYSTEM_FALLBACK` | AI_CONTRADICTORY_RESPONSE / ATTENTION_CLASSIFICATION_CONTRADICTION | **N/A (Fallback)** |
| 4 | Carmaland (Aina) | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc42fd040c6e2f261e1fd` | `AI_GENERATED` | — | **PASS** |
| 5 | Carmaland (Azera) | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc431d040c6e2f261e204` | `AI_GENERATED` | — | **PASS** |
| 6 | Carmaland (Freya) | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc433d040c6e2f261e20b` | `AI_GENERATED` | — | **PASS** |
| 7 | Carmaland (Luna) | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc434d040c6e2f261e212` | `AI_GENERATED` | — | **PASS** |
| 8 | Diamond Heights (Emerald) | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc435d040c6e2f261e219` | `AI_GENERATED` | — | **PASS** |
| 9 | Diamond Heights (Jade 2.0) | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc437d040c6e2f261e220` | `AI_GENERATED` | — | **PASS** |
| 10 | Diamond Heights (Jade) | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc439d040c6e2f261e227` | `AI_GENERATED` | — | **PASS** |
| 11 | Diamond Heights (Quarts) | Available | 100% | `READY_FOR_PRESENTATION` | `6b0cc43ad040c6e2f261e22e` | `AI_GENERATED` | — | **PASS** |
| 12 | Greenfields Farm Estate | Available | 70% | `ATTENTION_REQUIRED` | `6b0cc43bd040c6e2f261e235` | `AI_GENERATED` | — | **PASS** |
| 13 | Lipa Highlands Farm | Available | 65% | `ATTENTION_REQUIRED` | `6b0cc43dd040c6e2f261e23c` | `AI_GENERATED` | — | **PASS** |
| 14 | Nasugbu Coastal Retreat | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc43ed040c6e2f261e243` | `AI_GENERATED` | — | **PASS** |
| 15 | Nasugbu Coastal Retreat | Sold | 50% | `NOT_APPLICABLE` | `6b0cc440d040c6e2f261e24a` | `AI_GENERATED` | — | **PASS** |
| 16 | Riverside Villa | Available | 100% | `READY_FOR_PRESENTATION` | `6b0cc441d040c6e2f261e251` | `SYSTEM_FALLBACK` | AI_INVALID_RESPONSE / UNSUPPORTED_LEGAL_CLAIM | **N/A (Fallback)** |
| 17 | Riverside Villa | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc443d040c6e2f261e258` | `AI_GENERATED` | — | **PASS** |
| 18 | Sunridge Residences Lot 7 | Available | 100% | `ATTENTION_REQUIRED` | `6b0cc444d040c6e2f261e25f` | `AI_GENERATED` | — | **PASS** |
| 19 | Sunset Ridge Property | Available | 65% | `ATTENTION_REQUIRED` | `6b0cc448d040c6e2f261e267` | `AI_GENERATED` | — | **PASS** |
| 20 | Tanauan Business Center Lot | Available | 85% | `ATTENTION_REQUIRED` | `6b0cc449d040c6e2f261e26e` | `AI_GENERATED` | — | **PASS** |

## 3. System Fallback Details (2 of 20)
- **#3 Calaca Industrial Land** (`6ae48270a9cbc233fcb76ae5`, `Available`, `100%`, `ATTENTION_REQUIRED` due to missing description): `AI_CONTRADICTORY_RESPONSE` / `ATTENTION_CLASSIFICATION_CONTRADICTION`.
- **#16 Riverside Villa** (`6ae47c9aa9cbc233fcb76947`, `Available`, `100%`, `READY_FOR_PRESENTATION`): `AI_INVALID_RESPONSE` / `UNSUPPORTED_LEGAL_CLAIM`.

## 4. Files Generated
- `TerraGuide_Live_20_Audit_Evaluation.xlsx` (worksheets: `Live 20 Attempts`, `Narratives & Consistency`, `Summary Metrics`)
- `TerraGuide_Live_20_Audit_Evaluation_Report.md` (this report)
