/**
 * testAuditDuplicateGuard.mjs
 *
 * Regression tests for the backend duplicate-audit prevention guard in
 * backend/src/services/auditService.js.
 *
 * Stubs Mongoose model methods (Audit.findOne, Audit.create, Property.findById)
 * so tests run fast in-process without touching MongoDB or calling NVIDIA NIM.
 *
 * Tests verify:
 *   1. A second request within 30s is rejected with 429 / DUPLICATE_AUDIT_REQUEST.
 *   2. The rejection happens BEFORE Property.findById or AI quota reservation (no quota consumed).
 *   3. A request when no recent audit exists passes through and creates an audit.
 *   4. Error details include retryAfterSeconds and lastAuditId.
 *   5. retryAfterSeconds decreases as the audit ages toward 30s.
 *   6. Different properties are not blocked by another property's recent audit.
 *   7. The Audit.findOne query uses the 30s window.
 *   8. Concurrent requests for the same property are blocked by the in-flight lock,
 *      and the lock is released once the first request finishes.
 */

import assert from 'node:assert/strict';
import Audit from './src/models/Audit.js';
import Property from './src/models/Property.js';
import { generateAudit } from './src/services/auditService.js';

const originalAuditFindOne = Audit.findOne;
const originalAuditCreate = Audit.create;
const originalPropertyFindById = Property.findById;

// Ensure no NVIDIA API key is required; deterministic fallback runs cleanly
// if generateComplianceInsights throws AI_CONFIGURATION_ERROR without touching quota.
const originalApiKey = process.env.NVIDIA_API_KEY;
delete process.env.NVIDIA_API_KEY;

function makeTestProperty(id) {
  return {
    _id: id,
    name: 'Test Property',
    type: 'Residential',
    location: 'Batangas',
    status: 'Available',
    suitableFor: ['Primary Residence'],
    documents: { deed: 'verified', tax: 'verified', survey: 'verified' },
    description: 'Valid property description.',
    images: ['img.jpg'],
    price: 1000000,
    size: 100,
    lotSize: 100,
    owner: 'Owner',
  };
}

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ ${name}: ${err.message}`);
    failed++;
  }
}

console.log('\nDuplicate-Audit Guard Tests (auditService.generateAudit)\n');

try {
  await test('1. Rejects with 429 / DUPLICATE_AUDIT_REQUEST when a recent audit exists', async () => {
    Audit.findOne = () => ({
      select() { return this; },
      lean() {
        return Promise.resolve({
          _id: 'audit-id-abc123',
          generatedAt: new Date(Date.now() - 5_000),
        });
      },
    });
    Property.findById = async () => {
      throw new Error('Property.findById should not be called on duplicate');
    };

    let threw = false;
    try {
      await generateAudit('prop-1', 'admin-1');
    } catch (err) {
      threw = true;
      assert.equal(err.statusCode, 429);
      assert.equal(err.details?.error, 'DUPLICATE_AUDIT_REQUEST');
    }
    assert.ok(threw, 'Expected duplicate error to be thrown');
  });

  await test('2. Rejects before Property lookup and AI quota reservation', async () => {
    let propertyLookedUp = false;
    Audit.findOne = () => ({
      select() { return this; },
      lean() {
        return Promise.resolve({
          _id: 'audit-id-abc123',
          generatedAt: new Date(Date.now() - 5_000),
        });
      },
    });
    Property.findById = async () => {
      propertyLookedUp = true;
      return makeTestProperty('prop-2');
    };

    await assert.rejects(() => generateAudit('prop-2', 'admin-1'), { statusCode: 429 });
    assert.equal(propertyLookedUp, false, 'Must reject before Property.findById and AI quota reservation');
  });

  await test('3. Passes through when no recent audit exists (after 30s window)', async () => {
    Audit.findOne = () => ({
      select() { return this; },
      lean() { return Promise.resolve(null); },
    });
    Property.findById = async (id) => makeTestProperty(id);
    Audit.create = async (doc) => ({ _id: 'new-audit-1', ...doc });

    const audit = await generateAudit('prop-3', 'admin-1');
    assert.equal(audit._id, 'new-audit-1');
    assert.equal(audit.narrativeOrigin, 'SYSTEM_FALLBACK');
  });

  await test('4. Error details include retryAfterSeconds and lastAuditId', async () => {
    Audit.findOne = () => ({
      select() { return this; },
      lean() {
        return Promise.resolve({
          _id: 'audit-id-abc123',
          generatedAt: new Date(Date.now() - 5_000),
        });
      },
    });

    try {
      await generateAudit('prop-4', 'admin-1');
      assert.fail('Should have thrown');
    } catch (err) {
      assert.ok(Number.isInteger(err.details?.retryAfterSeconds));
      assert.ok(err.details.retryAfterSeconds >= 1 && err.details.retryAfterSeconds <= 30);
      assert.equal(err.details.lastAuditId, 'audit-id-abc123');
    }
  });

  await test('5. retryAfterSeconds decreases as the audit ages toward 30s', async () => {
    let waitAt5;
    Audit.findOne = () => ({
      select() { return this; },
      lean() {
        return Promise.resolve({
          _id: 'audit-id-5',
          generatedAt: new Date(Date.now() - 5_000),
        });
      },
    });
    try { await generateAudit('prop-5', 'admin-1'); } catch (err) { waitAt5 = err.details.retryAfterSeconds; }

    let waitAt20;
    Audit.findOne = () => ({
      select() { return this; },
      lean() {
        return Promise.resolve({
          _id: 'audit-id-20',
          generatedAt: new Date(Date.now() - 20_000),
        });
      },
    });
    try { await generateAudit('prop-5', 'admin-1'); } catch (err) { waitAt20 = err.details.retryAfterSeconds; }

    assert.ok(waitAt5 > waitAt20, `Expected ${waitAt5} > ${waitAt20}`);
  });

  await test('6. Guard is property-scoped (different properties are not blocked)', async () => {
    const capturedQueries = [];
    Audit.findOne = (query) => {
      capturedQueries.push(query);
      const recent = query.propertyId === 'prop-A'
        ? { _id: 'audit-A', generatedAt: new Date(Date.now() - 5_000) }
        : null;
      return {
        select() { return this; },
        lean() { return Promise.resolve(recent); },
      };
    };
    Property.findById = async (id) => makeTestProperty(id);
    Audit.create = async (doc) => ({ _id: 'new-audit-B', ...doc });

    await assert.rejects(() => generateAudit('prop-A', 'admin-1'), { statusCode: 429 });
    const auditB = await generateAudit('prop-B', 'admin-1');
    assert.equal(auditB._id, 'new-audit-B');
    assert.equal(capturedQueries[0].propertyId, 'prop-A');
    assert.equal(capturedQueries[1].propertyId, 'prop-B');
  });

  await test('7. Query uses 30s time window on generatedAt', async () => {
    let capturedQuery = null;
    Audit.findOne = (query) => {
      capturedQuery = query;
      return {
        select() { return this; },
        lean() { return Promise.resolve(null); },
      };
    };
    Property.findById = async (id) => makeTestProperty(id);
    Audit.create = async (doc) => ({ _id: 'new-audit-7', ...doc });

    const before = Date.now();
    await generateAudit('prop-7', 'admin-1');
    const after = Date.now();

    const threshold = capturedQuery.generatedAt.$gt.getTime();
    assert.ok(
      threshold >= before - 30_000 && threshold <= after - 30_000,
      `Threshold ${threshold} not within 30s window`
    );
  });

  await test('8. Concurrent requests for the same property are blocked by in-flight lock and released on completion', async () => {
    let releaseFirstFind;
    const firstFindStarted = new Promise((resolve) => {
      Audit.findOne = () => {
        resolve();
        return {
          select() { return this; },
          lean() {
            return new Promise((r) => {
              releaseFirstFind = () => r(null);
            });
          },
        };
      };
    });
    Property.findById = async (id) => makeTestProperty(id);
    Audit.create = async (doc) => ({ _id: 'new-audit-8', ...doc });

    const firstPromise = generateAudit('prop-concurrent', 'admin-1');
    await firstFindStarted;

    // Second concurrent request while first is still in flight
    await assert.rejects(
      () => generateAudit('prop-concurrent', 'admin-2'),
      (err) => err.statusCode === 429 && err.details?.error === 'DUPLICATE_AUDIT_REQUEST'
    );

    // Let first request complete
    releaseFirstFind();
    const firstAudit = await firstPromise;
    assert.equal(firstAudit._id, 'new-audit-8');

    // Verify in-flight lock was released (next call hits Audit.findOne, not in-flight error)
    let findOneHitAfterCompletion = false;
    Audit.findOne = () => {
      findOneHitAfterCompletion = true;
      return {
        select() { return this; },
        lean() { return Promise.resolve(null); },
      };
    };
    const afterLockRelease = await generateAudit('prop-concurrent', 'admin-2');
    assert.equal(findOneHitAfterCompletion, true);
    assert.equal(afterLockRelease._id, 'new-audit-8');
  });
} finally {
  Audit.findOne = originalAuditFindOne;
  Audit.create = originalAuditCreate;
  Property.findById = originalPropertyFindById;
  if (originalApiKey !== undefined) {
    process.env.NVIDIA_API_KEY = originalApiKey;
  }
}

console.log(`\n${passed + failed} tests: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
console.log('\nDuplicate-audit guard tests passed.');
