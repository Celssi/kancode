import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  chainRisk,
  isSplitChainFirstPart,
  resolveSplitBranch,
  shouldAssessForTicket,
  splitChainRiskApproved,
  splitSharedBranchForParent,
} from './splitChain.ts';

describe('split chain', () => {
  test('shared branch comes from parent', () => {
    const parent = {
      id: 'parent1234',
      title: 'Big feature',
      splitSharedBranch: 'kancode/parent1-big',
    };
    assert.equal(splitSharedBranchForParent(parent), 'kancode/parent1-big');
    assert.equal(
      resolveSplitBranch(
        { splitFromTicketId: 'parent1234', branch: null },
        parent
      ),
      'kancode/parent1-big'
    );
  });

  test('only first part needs risk when parent has none', () => {
    const project = { riskThreshold: 'high' as const };
    const run = { kind: 'implement' as const, riskApproved: false };
    const parent = { risk: null };
    assert.equal(
      shouldAssessForTicket(
        run,
        project,
        { risk: null, splitFromTicketId: 'p', blockedBy: [] },
        parent
      ),
      true
    );
    assert.equal(
      shouldAssessForTicket(
        run,
        project,
        { risk: null, splitFromTicketId: 'p', blockedBy: ['other'] },
        parent
      ),
      false
    );
    assert.equal(
      shouldAssessForTicket(
        run,
        project,
        { risk: null, splitFromTicketId: 'p', blockedBy: [] },
        { risk: { level: 'low' } as never }
      ),
      false
    );
  });

  test('chain risk falls back to parent', () => {
    const parentRisk = { level: 'low' as const, plan: 'x' };
    assert.equal(
      chainRisk({ risk: null }, { risk: parentRisk as never })?.level,
      'low'
    );
  });

  test('splitChainRiskApproved', () => {
    assert.equal(
      splitChainRiskApproved(
        { risk: { level: 'low', decision: 'approved' } as never },
        { riskThreshold: 'high' }
      ),
      true
    );
    assert.equal(
      splitChainRiskApproved(
        { risk: { level: 'high', decision: null } as never },
        { riskThreshold: 'medium' }
      ),
      false
    );
    assert.equal(
      splitChainRiskApproved(
        { risk: { level: 'low', decision: null } as never },
        { riskThreshold: 'medium' }
      ),
      true
    );
  });

  test('isSplitChainFirstPart', () => {
    assert.equal(
      isSplitChainFirstPart({ splitFromTicketId: 'p', blockedBy: [] }),
      true
    );
    assert.equal(
      isSplitChainFirstPart({ splitFromTicketId: 'p', blockedBy: ['a'] }),
      false
    );
  });
});
