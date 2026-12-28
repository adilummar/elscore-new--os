import { redirect } from 'next/navigation';

/** Sales has one report. Old links to this page still work. */
export default function SalesReportsPage() {
  redirect('/reports');
}
