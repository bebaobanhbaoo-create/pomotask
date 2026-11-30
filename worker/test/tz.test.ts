import { describe, expect, it } from 'vitest';
import { planImport } from '../../client/src/core/exchange';

describe('a plan parsed on the server lands on the account clock', () => {
  it('puts a 09:00 start at 09:00 in Vietnam, whatever clock the host keeps', () => {
    const state = { tasks: [], projects: [], tags: [], defaultProjectName: 'N', now: Date.UTC(2026, 11, 1, 3, 0), tzOffsetMinutes: 420 };
    const plan = planImport({ tasks: [{ title: 'X', due: '2026-12-01', start: '09:00' }] }, state as never);
    const op = plan.ops[0] as { kind: 'create'; fields: { reminderAt: number | null } };
    const at = op.fields.reminderAt!;
    expect(at).toBe(Date.UTC(2026, 11, 1, 2, 0));
  });

  it('resolves today by the account calendar, not the host one', () => {
    // 01:00 on 1 December in Vietnam is still 30 November in UTC.
    const now = Date.UTC(2026, 10, 30, 18, 0);
    const plan = planImport({ tasks: [{ title: 'X', due: 'today' }] }, { tasks: [], projects: [], tags: [], defaultProjectName: 'N', now, tzOffsetMinutes: 420 } as never);
    const op = plan.ops[0] as { kind: 'create'; fields: { dueDate: string } };
    expect(op.fields.dueDate).toBe('2026-12-01');
  });
});
