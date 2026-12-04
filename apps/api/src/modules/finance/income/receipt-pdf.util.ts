/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */

import type { ReceiptView } from './receipt.service';

const day = (d: Date | null) => (d ? new Date(d).toISOString().slice(0, 10) : 'Not set');
const money = (v: { toFixed(n: number): string }, currency: string) =>
  `${currency} ${Number(v.toFixed(2)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A one-page payment receipt, matching the bill PDF's layout. */
export function renderReceiptPdf(r: ReceiptView): Promise<Buffer> {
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
      doc.fontSize(11).fillColor('#64748b').text('Payment receipt', left, 76);
      doc.fontSize(11).fillColor('#0f172a').text(r.businessId, left, 50, { align: 'right', width: right - left });
      doc.fontSize(10).fillColor('#64748b').text(`Issued ${day(r.generatedAt)}`, left, 66, { align: 'right', width: right - left });
      doc.moveDown(2);
      rule();

      if (r.status === 'VOID') {
        doc.fontSize(12).fillColor('#b91c1c').text('VOID: this payment was reversed. This receipt is no longer valid.', left, doc.y);
        doc.moveDown();
      }

      doc.fontSize(10).fillColor('#64748b').text('Amount received', left, doc.y);
      doc.fontSize(24).fillColor('#0f172a').text(money(r.amount, r.currency), left, doc.y);
      doc.moveDown();
      rule();

      const info: Array<[string, string]> = [
        ['Bill', r.bill.businessId],
        ['Student', `${r.student.name} (${r.student.businessId})`],
        ...(r.parentName ? ([['Parent', r.parentName]] as Array<[string, string]>) : []),
        ...(r.bill.productName ? ([['For', r.bill.productName]] as Array<[string, string]>) : []),
        ['Payment date', day(r.payment.paymentDate)],
        ['Payment method', r.payment.method],
        ...(r.payment.transactionReference ? ([['Reference', r.payment.transactionReference]] as Array<[string, string]>) : []),
        ['Verified on', day(r.payment.verifiedAt)],
        ['Still owed on bill', money(r.bill.outstanding, r.currency)],
      ];
      for (const [k, v] of info) {
        const y = doc.y;
        doc.fontSize(10).fillColor('#64748b').text(k, left, y, { width: 120 });
        doc.fontSize(10).fillColor('#0f172a').text(v, left + 120, y, { width: right - left - 120 });
        doc.moveDown(0.2);
      }

      doc.fontSize(8).fillColor('#94a3b8').text('Issued after El Score Finance verified this payment.', left, 780, { width: right - left, align: 'center' });
      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
