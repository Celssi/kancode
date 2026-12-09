import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { activeRunHeadline, workProgressDetail } from './runDisplay.ts';

describe('activeRunHeadline', () => {
  it('prefers risk assessment and agent summary', () => {
    assert.equal(
      activeRunHeadline({
        status: 'running',
        phase: 'planning',
        activity: 'risk_assessment',
        summary: '',
      }),
      'Riskiarvioidaan'
    );
    assert.equal(
      activeRunHeadline({
        status: 'running',
        phase: 'implementing',
        summary: 'Lisätään testit',
      }),
      'Lisätään testit'
    );
    assert.equal(
      activeRunHeadline({
        status: 'running',
        phase: 'verifying',
        summary: '',
      }),
      'Ajaa testejä'
    );
  });
});

describe('workProgressDetail', () => {
  it('maps ticket status and live run', () => {
    assert.equal(
      workProgressDetail({ status: 'needs_approval' }, null),
      'Odottaa lupaa'
    );
    assert.equal(
      workProgressDetail(
        { status: 'in_progress' },
        {
          status: 'running',
          phase: 'planning',
          activity: 'risk_assessment',
          summary: '',
        }
      ),
      'Riskiarvioidaan'
    );
  });
});
