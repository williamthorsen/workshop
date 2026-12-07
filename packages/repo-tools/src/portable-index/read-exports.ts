import type TypeScript from 'typescript';

import type { TypeScriptModule } from './typescript-module.ts';

/** Reports whether a file exports a `const` initialized with a string or template literal. */
export function hasExportedStringConstant(ts: TypeScriptModule, sourceFile: TypeScript.SourceFile): boolean {
  return sourceFile.statements.some(
    (statement) =>
      ts.isVariableStatement(statement) &&
      hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword) &&
      statement.declarationList.declarations.some(
        (declaration) =>
          declaration.initializer !== undefined &&
          (ts.isStringLiteral(declaration.initializer) ||
            ts.isNoSubstitutionTemplateLiteral(declaration.initializer) ||
            ts.isTemplateExpression(declaration.initializer)),
      ),
  );
}

/** One export that a file declares itself. */
export interface ExportFact {
  description?: string;
  kind: ExportKind;
  name: string;
  signature?: string;
}

/** The kind of declaration behind an export. */
export type ExportKind = 'class' | 'const' | 'enum' | 'function' | 'type';

/**
 * Returns the exports that a file declares itself: exported declarations, `export { … }` of local bindings, and
 * default exports, each name once with the first description found.
 */
export function readExports(ts: TypeScriptModule, sourceFile: TypeScript.SourceFile): ExportFact[] {
  const locals = new Map<string, Omit<ExportFact, 'name'>>();
  const exported: ExportFact[] = [];
  for (const statement of sourceFile.statements) {
    const isExported = hasModifier(ts, statement, ts.SyntaxKind.ExportKeyword);
    for (const declared of readDeclarations(ts, statement)) {
      const description = describeNode(ts, declared.node);
      const fact = { ...declared.fact, ...(description !== undefined && { description }) };
      if (!locals.has(declared.name)) locals.set(declared.name, fact);
      if (!isExported) continue;
      exported.push({ name: declared.name, ...fact });
    }
    if (!ts.isExportAssignment(statement)) continue;
    const description = describeNode(ts, statement);
    exported.push({ kind: 'const', name: 'default', ...(description !== undefined && { description }) });
  }
  for (const statement of sourceFile.statements) {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier !== undefined) continue;
    const clause = statement.exportClause;
    if (clause === undefined || !ts.isNamedExports(clause)) continue;
    for (const element of clause.elements) {
      const local = locals.get((element.propertyName ?? element.name).text);
      const isTypeOnly = statement.isTypeOnly || element.isTypeOnly;
      exported.push({
        name: element.name.text,
        ...(local ?? { kind: 'const' }),
        ...(isTypeOnly && { kind: 'type' }),
      });
    }
  }
  return mergeExports(exported);
}

/** Keeps each export name once, in first-seen order, filling a missing description from a later occurrence. */
export function mergeExports(exports: readonly ExportFact[]): ExportFact[] {
  const byName = new Map<string, ExportFact>();
  for (const fact of exports) {
    const seen = byName.get(fact.name);
    if (seen === undefined) byName.set(fact.name, fact);
    else if (seen.description === undefined && fact.description !== undefined) {
      byName.set(fact.name, { ...seen, description: fact.description });
    }
  }
  return byName.values().toArray();
}

/** Returns a file's `export … from` statements. */
export function readReexports(ts: TypeScriptModule, sourceFile: TypeScript.SourceFile): ReexportFact[] {
  const reexports: ReexportFact[] = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier === undefined) continue;
    if (!ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const clause = statement.exportClause;
    let names: ReexportFact['names'];
    if (clause === undefined) names = '*';
    else if (ts.isNamedExports(clause)) {
      names = clause.elements.map((element) => ({
        exported: element.name.text,
        imported: (element.propertyName ?? element.name).text,
        isTypeOnly: element.isTypeOnly,
      }));
    } else names = [{ exported: clause.name.text, imported: '*', isTypeOnly: false }];
    reexports.push({ isTypeOnly: statement.isTypeOnly, names, specifier: statement.moduleSpecifier.text });
  }
  return reexports;
}

/** One `export … from` statement: every name (`*`), or the listed names, each under its exported name. */
export interface ReexportFact {
  isTypeOnly: boolean;
  names: '*' | Array<{ exported: string; imported: string; isTypeOnly: boolean }>;
  specifier: string;
}

// region | Helpers

/** Builds a function's signature from its name, type parameters, parameters, and return type. */
function buildSignature(
  name: string,
  fn: TypeScript.ArrowFunction | TypeScript.FunctionDeclaration | TypeScript.FunctionExpression,
): string {
  const typeParameters = fn.typeParameters ? `<${fn.typeParameters.map((p) => p.getText()).join(', ')}>` : '';
  const parameters = fn.parameters.map((p) => p.getText()).join(', ');
  const returnType = fn.type ? `: ${fn.type.getText()}` : '';
  return `${name}${typeParameters}(${parameters})${returnType}`.replaceAll(/\s+/g, ' ');
}

/** Returns the first paragraph of a node's JSDoc, with its whitespace collapsed, or `undefined`. */
function describeNode(ts: TypeScriptModule, node: TypeScript.Node): string | undefined {
  const doc = ts.getJSDocCommentsAndTags(node).findLast((entry) => ts.isJSDoc(entry));
  if (doc === undefined || !ts.isJSDoc(doc)) return undefined;
  const comment = typeof doc.comment === 'string' ? doc.comment : ts.getTextOfJSDocComment(doc.comment);
  const paragraph = comment
    ?.trim()
    .split(/\n\s*\n/, 1)[0]
    ?.replaceAll(/\s+/g, ' ');
  return paragraph === undefined || paragraph === '' ? undefined : paragraph;
}

/** Returns the kind and signature of a variable declaration's initializer. */
function describeVariable(
  ts: TypeScriptModule,
  declaration: TypeScript.VariableDeclaration,
  name: string,
): { kind: ExportKind; signature?: string } {
  const { initializer } = declaration;
  if (initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) {
    return { kind: 'function', signature: buildSignature(name, initializer) };
  }
  return { kind: 'const' };
}

/** Reports whether a statement has a modifier of the given kind. */
function hasModifier(ts: TypeScriptModule, node: TypeScript.Node, kind: TypeScript.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((modifier) => modifier.kind === kind);
}

/** Returns the names and facts that one top-level statement declares. */
function readDeclarations(
  ts: TypeScriptModule,
  statement: TypeScript.Statement,
): Array<{ fact: Omit<ExportFact, 'name' | 'description'>; name: string; node: TypeScript.Node }> {
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map((declaration) => {
      const name = declaration.name.getText();
      return { fact: describeVariable(ts, declaration, name), name, node: declaration };
    });
  }
  if (ts.isFunctionDeclaration(statement)) {
    const name = statement.name?.text ?? 'default';
    return [
      {
        fact: { kind: 'function', signature: buildSignature(name, statement) },
        name,
        node: statement,
      },
    ];
  }
  if (ts.isClassDeclaration(statement)) {
    return [
      {
        fact: { kind: 'class' },
        name: statement.name?.text ?? 'default',
        node: statement,
      },
    ];
  }
  if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
    return [{ fact: { kind: 'type' }, name: statement.name.text, node: statement }];
  }
  if (ts.isEnumDeclaration(statement)) return [{ fact: { kind: 'enum' }, name: statement.name.text, node: statement }];
  return [];
}

// endregion | Helpers
