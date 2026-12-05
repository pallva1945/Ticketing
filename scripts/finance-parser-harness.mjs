import fs from 'node:fs';
import ts from 'typescript';

/** Execute the actual pure frontend parser prefixes; UI imports are inert stubs. */
export function loadFinanceParser(file, end, name, overrides = {}) {
  const source = fs.readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8').split(end)[0];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const dependencies = [];
  for (const node of ast.statements) {
    if (!ts.isImportDeclaration(node)) continue;
    const clause = node.importClause;
    if (clause?.name) dependencies.push(clause.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      dependencies.push(...clause.namedBindings.elements.map(element => element.name.text));
    }
  }
  const body = source.replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '').replace(/^export /gm, '');
  const compiled = ts.transpileModule(body, { compilerOptions: { target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  return new Function(...dependencies, `${compiled}\nreturn ${name};`)(...dependencies.map(name => overrides[name] ?? (() => null)));
}

export const parseVb = loadFinanceParser('VareseBasketballDashboard', 'const COLORS =', 'parseVbPnlSheetData');
export const parseVenue = loadFinanceParser('VenueOpsDashboard', 'export const VenueOpsDashboard', 'parseVenueOpsSheetData');
export const parseBops = loadFinanceParser('BOpsDashboard', 'export const BOpsDashboard', 'parseBopsSheetData');
