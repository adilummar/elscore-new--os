import { deflateRawSync } from 'zlib';

import { batches, prepareRows, readPhone, TEMPLATE } from './lead-rows';
import { readTable } from './read-table';

const bytes = (s: string) => new TextEncoder().encode(s);

/** A small .xlsx as Excel writes it: compressed parts and a central directory. */
function xlsx(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(data.length, 20); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    directory.push(central, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...directory, end]));
}

describe('reading the file', () => {
  it('reads CSV with quotes, line breaks inside a cell and a byte order mark', async () => {
    expect(await readTable(bytes('\ufeffName,Note\r\n"Ali, Noor","says ""hi""\nagain"\r\n\r\n'))).toEqual([['Name', 'Note'], ['Ali, Noor', 'says "hi"\nagain']]);
  });

  it('reads semicolons, and the UTF-16 tab file Facebook exports', async () => {
    expect(await readTable(bytes('Name;Phone\nNoor;+971501234567'))).toEqual([['Name', 'Phone'], ['Noor', '+971501234567']]);
    const fb = new Uint8Array(Buffer.from('\ufefffull_name\tphone_number\nنور\tp:+971501234567', 'utf16le'));
    expect(await readTable(fb)).toEqual([['full_name', 'phone_number'], ['نور', 'p:+971501234567']]);
  });

  it('reads the first sheet of an Excel file, with gaps, typed numbers and inline text', async () => {
    const file = xlsx({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Leads" sheetId="3" r:id="rId7"/><sheet name="Other" sheetId="1" r:id="rId1"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><t>Phone</t></si><si><r><t>Ali </t></r><r><t xml:space="preserve">&amp; Noor</t></r></si><si/></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet/>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"/><row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="1"/><c r="C3"><v>9.71501234567E11</v></c></row><row r="4"><c r="A4" t="inlineStr"><is><t>Sam</t></is></c><c r="C4"><v>971501234568</v></c></row></sheetData></worksheet>',
    });
    expect(await readTable(file)).toEqual([['Name', '', 'Phone'], ['Ali & Noor', '', '971501234567'], ['Sam', '', '971501234568']]);
  });

  it('explains an old Excel file and a broken one', async () => {
    await expect(readTable(new Uint8Array([0xd0, 0xcf, 1, 1]))).rejects.toThrow('Save it as .xlsx');
    await expect(readTable(new Uint8Array([0x50, 0x4b, 1, 1]))).rejects.toThrow('could not be read');
  });
});

describe('phone numbers', () => {
  it.each([
    ['+971 50 123 4567', '+971', '+971501234567'], ['p:+971501234567', '+971', '+971501234567'], ['00971501234567', '+971', '+971501234567'],
    ['0501234567', '+971', '+971501234567'], ['501234567', '+971', '+971501234567'], ['971501234567', '+971', '+971501234567'],
    ['9876543210', '+91', '+919876543210'], ['919876543210', '+971', '+919876543210'], ['+4915112345678', '+971', '+4915112345678'],
    ['9876543210', '+971', null], ['+97150123', '+971', null], ['9.71E+11', '+971', null], ['abc', '+971', null],
  ])('%s with %s is %s', (text, code, expected) => expect(readPhone(text, code)).toBe(expected));
});

describe('the lines', () => {
  const options = { dialCode: '+971', source: 'GOOGLE' };
  it('understands its own sample', async () => {
    const [r] = prepareRows(await readTable(bytes(TEMPLATE)), options);
    expect(r).toEqual({ line: 2, problem: null, row: { firstName: 'Example Parent', primaryPhone: '+971501234567', whatsappNumber: '', email: 'parent@example.com', source: 'META_FACEBOOK', studentName: 'Example Student', note: 'Wants Maths for Grade 8' } });
  });

  it('finds each problem and uses the chosen source for an empty one', () => {
    const rows = prepareRows([
      ['First Name', 'Last Name', 'Mobile No.', 'E-mail', 'Platform'],
      ['Noor', 'Ali', '0501234567', '', ''], ['Sam', '', '+971501234567', '', 'ig'], ['Ana', '', '', '', ''], ['Joe', '', '0501234568', 'joe', ''], ['Kim', '', '0501234569', '', 'TikTok'],
    ], options);
    expect(rows[0]!.row).toMatchObject({ firstName: 'Noor Ali', source: 'GOOGLE' });
    expect(rows.map((r) => r.problem)).toEqual([null, 'Same number as line 2', 'Phone number missing', 'Email address is not valid', 'Unknown source "TikTok"']);
  });

  it('refuses a file with no phone column, no leads or too many', () => {
    expect(() => prepareRows([['Name'], ['Noor']], options)).toThrow('No phone column');
    expect(() => prepareRows([['Phone']], options)).toThrow('no leads');
    expect(() => prepareRows([['Phone'], ...Array.from({ length: 1001 }, () => ['1'])], options)).toThrow('1001 leads');
  });

  it('sends at most 50 lines and 80 KB at a time', () => {
    const row = (note: string) => ({ row: { firstName: '', primaryPhone: '', whatsappNumber: '', email: '', source: '', studentName: '', note } });
    expect(batches(Array.from({ length: 120 }, () => row(''))).map((b) => b.length)).toEqual([50, 50, 20]);
    expect(batches(Array.from({ length: 50 }, () => row('ن'.repeat(1000)))).length).toBeGreaterThan(1);
  });
});
