"use client";

import * as React from 'react';
import { Select } from '@/components/ui/Select';

export interface SalesPerson { id: string; userId: string; firstName: string; lastName: string }

export type AssignChoice = { assign: 'PERSON' | 'ROUND_ROBIN' | 'NOBODY'; assignedToUserId?: string };

/** Who gets the leads. The value is null until something is chosen. */
export function AssignTo({ value, onChange, people, allowNobody = false }: {
  value: AssignChoice | null;
  onChange: (v: AssignChoice | null) => void;
  people: SalesPerson[];
  allowNobody?: boolean;
}) {
  return (
    <label className="block space-y-1.5 text-sm font-medium">
      <span>Give to</span>
      <Select
        value={value?.assignedToUserId ?? value?.assign ?? ''}
        onChange={(e) => {
          const v = e.target.value;
          onChange(!v ? null : v === 'ROUND_ROBIN' || v === 'NOBODY' ? { assign: v } : { assign: 'PERSON', assignedToUserId: v });
        }}
      >
        <option value="">Choose</option>
        <option value="ROUND_ROBIN">Share by round robin</option>
        {allowNobody && <option value="NOBODY">Nobody yet</option>}
        <optgroup label="One person">
          {people.map((p) => <option key={p.id} value={p.userId}>{p.firstName} {p.lastName}</option>)}
        </optgroup>
      </Select>
    </label>
  );
}
