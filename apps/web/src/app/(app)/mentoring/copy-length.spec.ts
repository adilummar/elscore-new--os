import { readFileSync, readdirSync } from 'fs';
import { join, relative } from 'path';

import * as ts from 'typescript';

/**
 * The client found Mentoring too wordy, so its screens keep to short text: no description under a page title, one short help line at most, and
 * a rule worth keeping behind an InfoTip. This reads the source of every Mentoring screen and fails when a long text comes back.
 */
const LIMIT = 20;
const TIP_LIMIT = 35;
const ROOTS = [__dirname, join(__dirname, '../dashboard')];
const DASHBOARDS = ['HeadDashboard.tsx', 'MentorDashboard.tsx'].map((f) => join(__dirname, '../../../components/dashboard', f));

const filesIn = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const path = join(dir, e.name);
  if (e.isDirectory()) return filesIn(path);
  return /\.tsx?$/.test(e.name) && !/\.spec\.tsx?$/.test(e.name) ? [path] : [];
});
const wordsOf = (text: string) => text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;
/** Sentences start with a capital and hold plain words, which leaves class names, paths and queries out. */
const isSentence = (text: string) => /^\s*[A-Z]/.test(text) && !/[a-z]-\[|\b(flex|rounded|text-(xs|sm)|px-\d)\b/.test(text);

/** The words of one element: its own text and the inline values between it, but not text inside other elements. */
const textOf = (node: ts.JsxElement) => node.children.map((c) => (ts.isJsxText(c) ? c.text : ts.isJsxExpression(c) ? ' x ' : ' ')).join('');

function longTexts(source: string, name = 'screen.tsx'): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const add = (node: ts.Node, text: string, limit: number) => {
    if (wordsOf(text) > limit) found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} (${wordsOf(text)} words) ${text.replace(/\s+/g, ' ').trim()}`);
  };
  const visit = (node: ts.Node, limit: number) => {
    let next = limit;
    if (ts.isJsxElement(node)) {
      if (node.openingElement.tagName.getText() === 'InfoTip') next = TIP_LIMIT;
      add(node, textOf(node), next);
    } else if (ts.isJsxAttribute(node)) {
      const attribute = node.name.getText();
      if (attribute === 'className') return;
      if (attribute === 'tip') next = TIP_LIMIT;
      if (attribute === 'subtitle' && node.initializer && ts.isStringLiteral(node.initializer)) found.push(`${name}: a description under a title: ${node.initializer.text}`);
    } else if (ts.isStringLiteralLike(node)) {
      if (isSentence(node.text)) add(node, node.text, limit);
    } else if (ts.isTemplateExpression(node)) {
      const text = node.head.text + node.templateSpans.map((s) => ` x ${s.literal.text}`).join('');
      if (isSentence(text)) add(node, text, limit);
    }
    ts.forEachChild(node, (child) => visit(child, next));
  };
  visit(file, LIMIT);
  return found;
}

describe('Mentoring screens stay short', () => {
  it('has no text over the limit and no description under a page title', () => {
    const files = [...ROOTS.flatMap(filesIn), ...DASHBOARDS];
    expect(files.length).toBeGreaterThan(40);
    expect(files.flatMap((f) => longTexts(readFileSync(f, 'utf8'), relative(__dirname, f).replace(/\\/g, '/')))).toEqual([]);
  });

  it('catches a long paragraph, a long message and a description, and lets an InfoTip hold a little more', () => {
    const long = `One ${'word '.repeat(25)}end`;
    expect(longTexts(`const a = <p>${long}</p>;`)).toHaveLength(1);
    expect(longTexts(`const a = '${long}';`)).toHaveLength(1);
    expect(longTexts('const a = <PageHeader title="Tasks" subtitle="Your tasks." />;')).toHaveLength(1);
    expect(longTexts(`const a = <InfoTip about="x">${long}</InfoTip>;`)).toEqual([]);
    expect(longTexts('const a = <p>Short text.</p>;')).toEqual([]);
  });
});
