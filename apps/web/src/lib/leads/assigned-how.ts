/** How a lead got its owner, as shown in the distribution history and on the lead. */
export const ASSIGNED_HOW: Record<string, string> = {
  AUTOMATIC_ROUND_ROBIN: 'Round robin',
  MANUAL_SALES_HEAD: 'By Sales Head',
  COUNSELLOR_SELF_CREATED: 'Added by counsellor',
  REFERRAL: 'Referral',
  REASSIGNMENT: 'Previous counsellor',
  REOPENED: 'Lead reopened',
};
