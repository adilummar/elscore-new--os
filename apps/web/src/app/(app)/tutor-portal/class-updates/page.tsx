"use client";

import * as React from 'react';
import { LOOK_BACK_DAYS } from '@/components/dashboard/tutor-home-view';
import { AskedDates, DateRangePage } from '../DateRangePage';
import { MyClasses } from '../TutorClasses';

/** The tutor's own classes with the form to send each update. It opens on the same days the dashboard counts updates for, or on the dates in the link. */
export default function TutorClassUpdatesPage({ searchParams }: { searchParams?: AskedDates }) {
  return <DateRangePage title="Class updates" daysBack={LOOK_BACK_DAYS} daysAhead={0} asked={searchParams} info="A class is consumed, and paid, once your Mentor verifies it and you finish your steps. The order does not matter.">{(from, to) => <MyClasses from={from} to={to} />}</DateRangePage>;
}
