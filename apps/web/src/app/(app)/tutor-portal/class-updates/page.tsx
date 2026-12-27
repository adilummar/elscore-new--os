"use client";

import * as React from 'react';
import { LOOK_BACK_DAYS } from '@/components/dashboard/tutor-home-view';
import { DateRangePage } from '../DateRangePage';
import { MyClasses } from '../TutorClasses';

/** The tutor's own classes with the form to send each update. It opens on the same days the dashboard counts updates for. */
export default function TutorClassUpdatesPage() {
  return <DateRangePage title="Class updates" daysBack={LOOK_BACK_DAYS} daysAhead={0}>{(from, to) => <MyClasses from={from} to={to} />}</DateRangePage>;
}
