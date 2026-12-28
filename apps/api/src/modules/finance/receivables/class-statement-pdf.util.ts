/* eslint-disable @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */

import { formatRange } from '../../tutor/tutor-availability';

import { ClassStatement, lengthText } from './class-statement';

const dateText = (iso: string, weekday = false) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric', ...(weekday ? { weekday: 'short' } : {}) });
const countText = (n: number) => `${n} ${n === 1 ? 'class' : 'classes'}`;

const LEFT = 50;
const RIGHT = 545;
const BOTTOM = 760;
const COLUMNS = [
  { label: 'No.', x: LEFT, width: 28 },
  { label: 'Date', x: 80, width: 100 },
  { label: 'Time (UAE)', x: 184, width: 118 },
  { label: 'Subject', x: 306, width: 90 },
  { label: 'Tutor', x: 400, width: 88 },
  { label: 'Length', x: 490, width: RIGHT - 490 },
] as const;

/** The class statement for a parent, matching the receipt's look. The table heading repeats on every page. */
export function renderClassStatementPdf(s: ClassStatement, now: Date = new Date()): Promise<Buffer> {
  const PDFDocument = require('pdfkit');
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 50, size: 'A4', bufferPages: true, info: { Title: `Class statement ${s.student.businessId}` } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const width = RIGHT - LEFT;
      const line = (y: number) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).strokeColor('#e2e8f0').stroke();
      const issued = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(now);

      doc.fontSize(20).fillColor('#0f172a').text('El Score Academy', LEFT, 50);
      doc.fontSize(11).fillColor('#64748b').text('Class statement', LEFT, 76);
      doc.fontSize(10).fillColor('#64748b').text(`Issued ${dateText(issued)}`, LEFT, 54, { align: 'right', width });
      line(100);

      let y = 112;
      const info: Array<[string, string]> = [
        ['Student', `${s.student.name} (${s.student.businessId})${s.student.grade ? `, ${s.student.grade}` : ''}`],
        ...(s.parentName ? ([['Parent', s.parentName]] as Array<[string, string]>) : []),
        ['Period', s.from ? `${dateText(s.from)} to ${dateText(s.to)}` : `Up to ${dateText(s.to)}`],
        ['Total', `${countText(s.classes.length)}, ${lengthText(s.totalMinutes)}`],
        ...(s.subjects.length > 1 ? ([['By subject', s.subjects.map((x) => `${x.subject}: ${countText(x.classes)}, ${lengthText(x.minutes)}`).join('\n')]] as Array<[string, string]>) : []),
      ];
      for (const [label, value] of info) {
        doc.fontSize(10).fillColor('#64748b').text(label, LEFT, y, { width: 90 });
        doc.fontSize(10).fillColor('#0f172a').text(value, LEFT + 90, y, { width: width - 90 });
        y = (doc.y as number) + 4;
      }
      y += 12;

      const heading = () => {
        doc.rect(LEFT - 4, y - 5, width + 8, 20).fill('#f1f5f9');
        for (const c of COLUMNS) doc.font('Helvetica-Bold').fontSize(9).fillColor('#334155').text(c.label, c.x, y, { width: c.width });
        doc.font('Helvetica');
        y += 22;
      };
      heading();

      if (s.classes.length === 0) doc.fontSize(10).fillColor('#64748b').text('No classes in this period.', LEFT, y);
      s.classes.forEach((c, i) => {
        const cells = [String(i + 1), dateText(c.date, true), formatRange(c.startMinute, c.endMinute), c.subject, c.tutor, lengthText(c.minutes)];
        doc.fontSize(9);
        const height = Math.max(...cells.map((t, k) => doc.heightOfString(t, { width: COLUMNS[k].width }) as number));
        if (y + height > BOTTOM) {
          doc.addPage();
          y = 55;
          heading();
        }
        cells.forEach((t, k) => doc.fontSize(9).fillColor('#0f172a').text(t, COLUMNS[k].x, y, { width: COLUMNS[k].width }));
        y += height + 5;
        line(y);
        y += 6;
      });

      const pages = doc.bufferedPageRange().count as number;
      for (let p = 0; p < pages; p++) {
        doc.switchToPage(p);
        // Text below the page margin would start a new page, so the margin is lifted for the footer.
        doc.page.margins.bottom = 0;
        doc.fontSize(8).fillColor('#94a3b8').text(`Verified classes only. Page ${p + 1} of ${pages}`, LEFT, 790, { width, align: 'center' });
      }
      doc.end();
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}
