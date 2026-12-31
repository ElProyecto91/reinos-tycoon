import ts from 'typescript';
import { globSync, readFileSync } from 'node:fs';

/** Claves de todos los textos marcados con tr en el código. Solo lo usan las pruebas. */
export function keysInCode(): string[] {
  const keys = new Set<string>();
  for (const file of globSync('src/**/*.{ts,tsx}')) {
    if (file.includes('i18n') || file.includes('.test.')) continue;
    const visit = (node: ts.Node) => {
      if (ts.isTaggedTemplateExpression(node) && node.tag.getText() === 'tr') {
        const t = node.template;
        keys.add(ts.isNoSubstitutionTemplateLiteral(t) ? t.text : t.head.text + t.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(''));
      }
      if (ts.isCallExpression(node) && node.expression.getText() === 'tr' && ts.isStringLiteral(node.arguments[0])) keys.add(node.arguments[0].text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true));
  }
  return [...keys];
}

/** Textos de las tablas fijas de las pantallas (fuera de los componentes): empiezan por mayúscula o tienen varias palabras. */
export function tablesInPages(): string[] {
  const texts = new Set<string>();
  for (const file of globSync('src/{pages,components}/**/*.tsx')) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isFunctionLike(node) || ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxAttribute(node)) return;
      if (ts.isStringLiteral(node) && /^(?!M\d)[A-ZÁÉÍÓÚ][^#]*[a-záéíóú]/.test(node.text)) texts.add(node.text);
      ts.forEachChild(node, visit);
    };
    source.statements.filter((s) => ts.isVariableStatement(s)).forEach(visit);
  }
  return [...texts];
}
