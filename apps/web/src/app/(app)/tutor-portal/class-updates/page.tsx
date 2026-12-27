"use client";

import * as React from 'react';
import { LOOK_BACK_DAYS } from '@/components/dashboard/tutor-home-view';
import { DateRangePage } from '../DateRangePage';
import { MyClasses } from '../TutorClasses';

/** The tutor's own classes with the form to send each update. It opens on the same days the dashboard counts updates for, or on one day from a ?date= link. */
export default function TutorClassUpdatesPage({ searchParams }: { searchParams?: { date?: string } }) {
  return <DateRangePage title="Class updates" daysBack={LOOK_BACK_DAYS} daysAhead={0} day={searchParams?.date} info="A class is consumed, and paid, once your Mentor verifies it and you finish your steps. The order does not matter.">{(from, to) => <MyClasses from={from} to={to} />}</DateRangePage>;
}
