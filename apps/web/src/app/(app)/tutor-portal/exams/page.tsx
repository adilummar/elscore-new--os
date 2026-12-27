"use client";

import * as React from 'react';
import { LOOK_AHEAD_DAYS, LOOK_BACK_DAYS } from '@/components/dashboard/tutor-home-view';
import { AskedDates, DateRangePage } from '../DateRangePage';
import { MyExams } from '../TutorExams';

/** The tutor's own exams with the steps that are theirs. It opens on the same days the dashboard counts exam papers for. */
export default function TutorExamsPage({ searchParams }: { searchParams?: AskedDates }) {
  return <DateRangePage asked={searchParams} title="Exams" daysBack={LOOK_BACK_DAYS} daysAhead={LOOK_AHEAD_DAYS}>{(from, to) => <MyExams from={from} to={to} />}</DateRangePage>;
}
