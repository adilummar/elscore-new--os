/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */

export interface BillPdfData {
  businessId: string;
  currency: string;
  createdAt: Date;
  dueDate: Date | null;
  paymentStatus: string;
  productName: string | null;
  billingMonth: Date | null;
  hoursPurchased: { toString(): string } | null;
  subtotal: { toFixed(n: number): string };
  discountAmount: { toFixed(n: number): string };
  total: { toFixed(n: number): string };
  amountPaid: { toFixed(n: number): string };
  outstanding: { toFixed(n: number): string };
  student: { name: string; businessId: string };
  parentName: string | null;
  lineItems: Array<{ type: string; description: string; quantity: number; unitAmount: { toFixed(n: number): string }; totalAmount: { toFixed(n: number): string } }>;
  collections: Array<{ businessId: string; amount: { toFixed(n: number): string }; collectedAt: Date; status: string }>;
}

const STATUS_LABEL: Record<string, string> = {
  UNPAID: 'Submitted', // client documents, owner decision 2026-12-22
  PARTIALLY_PAID: 'Partially paid',
  PAID: 'Paid',
  OVERDUE: 'Overdue',
  CANCELLED: 'Cancelled',
};

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : 'Not set');
const money = (v: { toFixed(n: number): string }, currency: string) => `${currency} ${Number(v.toFixed(2)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A plain, printable bill: who it is for, what it covers, what has been paid. */
export function renderBillPdf(bill: BillPdfData): Promise<Buffer> {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = 50;
      const right = 545;
      const rule = () => doc.moveTo(left, doc.y).lineTo(right, doc.y).strokeColor('#e2e8f0').stroke().moveDown(0.6);

      doc.fontSize(20).fillColor('#0f172a').text('El Score Academy', left, 50);
      doc.fontSize(11).fillColor('#64748b').text('Bill', left, 76);
      doc.fontSize(11).fillColor('#0f172a').text(bill.businessId, left, 50, { align: 'right', width: right - left });
      doc.fontSize(10).fillColor('#64748b').text(`Issued ${day(bill.createdAt)}`, left, 66, { align: 'right', width: right - left });
      doc.moveDown(2);
      rule();

      const info: Array<[string, string]> = [
        ['Student', `${bill.student.name} (${bill.student.businessId})`],
        ...(bill.parentName ? ([['Parent', bill.parentName]] as Array<[string, string]>) : []),
        ...(bill.productName ? ([['For', bill.productName]] as Array<[string, string]>) : []),
        ...(bill.billingMonth ? ([['Month', new Date(bill.billingMonth).toISOString().slice(0, 7)]] as Array<[string, string]>) : []),
        ...(bill.hoursPurchased ? ([['Hours', bill.hoursPurchased.toString()]] as Array<[string, string]>) : []),
        ['Due', day(bill.dueDate)],
        ['Status', STATUS_LABEL[bill.paymentStatus] ?? bill.paymentStatus],
      ];
      for (const [k, v] of info) {
        const y = doc.y;
        doc.fontSize(10).fillColor('#64748b').text(k, left, y, { width: 90 });
        doc.fontSize(10).fillColor('#0f172a').text(v, left + 90, y, { width: right - left - 90 });
      }
      doc.moveDown();
      rule();

      const col = { desc: left, qty: 330, unit: 395, total: 470 };
      const head = doc.y;
      doc.fontSize(9).fillColor('#64748b');
      doc.text('Description', col.desc, head);
      doc.text('Qty', col.qty, head, { width: 50, align: 'right' });
      doc.text('Unit', col.unit, head, { width: 65, align: 'right' });
      doc.text('Amount', col.total, head, { width: right - col.total, align: 'right' });
      doc.moveDown(0.8);
      for (const item of bill.lineItems) {
        const y = doc.y;
        doc.fontSize(10).fillColor('#0f172a').text(item.description, col.desc, y, { width: 270 });
        const after = doc.y;
        doc.text(String(item.quantity), col.qty, y, { width: 50, align: 'right' });
        doc.text(Number(item.unitAmount.toFixed(2)).toFixed(2), col.unit, y, { width: 65, align: 'right' });
        doc.text(Number(item.totalAmount.toFixed(2)).toFixed(2), col.total, y, { width: right - col.total, align: 'right' });
        doc.y = Math.max(after, y + 14);
        doc.moveDown(0.3);
      }
      rule();

      const line = (label: string, value: string, strong = false) => {
        const y = doc.y;
        doc.fontSize(strong ? 12 : 10).fillColor(strong ? '#0f172a' : '#475569').text(label, 330, y, { width: 130 });
        doc.text(value, 440, y, { width: right - 440, align: 'right' });
        doc.moveDown(0.3);
      };
      line('Subtotal', money(bill.subtotal, bill.currency));
      if (Number(bill.discountAmount.toFixed(2)) > 0) line('Discount', `- ${money(bill.discountAmount, bill.currency)}`);
      line('Total', money(bill.total, bill.currency), true);
      line('Paid', money(bill.amountPaid, bill.currency));
      line('Still to pay', money(bill.outstanding, bill.currency), true);

      const paid = bill.collections.filter((c) => c.status === 'POSTED');
      if (paid.length > 0) {
        doc.moveDown();
        doc.fontSize(11).fillColor('#0f172a').text('Payments received', left, doc.y);
        doc.moveDown(0.3);
        for (const c of paid) {
          doc.fontSize(10).fillColor('#475569').text(`${day(c.collectedAt)}   ${c.businessId}   ${money(c.amount, bill.currency)}`, left, doc.y);
        }
      }

      doc.fontSize(8).fillColor('#94a3b8').text('This bill is a statement of what is owed. A receipt is issued for each verified payment.', left, 780, { width: right - left, align: 'center' });
      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
