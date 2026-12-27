"use client";

import * as React from 'react';
import { MyEarnings } from '../TutorEarnings';

/** The tutor's own classes and earnings, as a month calendar. */
export default function TutorEarningsPage() {
  return <div className="mx-auto max-w-5xl p-4"><MyEarnings /></div>;
}
