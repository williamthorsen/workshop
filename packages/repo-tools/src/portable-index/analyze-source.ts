import type TypeScript from 'typescript';

import {
  type ExportFact,
  hasExportedStringConstant,
  readExports,
  readReexports,
  type ReexportFact,
} from './read-exports.ts';
import type { TypeScriptModule } from './typescript-module.ts';

/**
 * Derives the facts that the index records from one source file, parsing it in syntax-only mode, without a program or a
 * type checker.
 */
export function analyzeSource(ts: TypeScriptModule, fileName: string, text: string): SourceFacts {
  const scriptKind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind);
  const walker = new SourceWalker(ts, sourceFile);
  walker.walk();
  return {
    browserGlobals: [...walker.browserGlobals].filter((name) => !walker.declared.has(name)).toSorted(),
    directive: readDirective(ts, sourceFile),
    domTypes: [...walker.domTypes].filter((name) => !walker.declared.has(name)).toSorted(),
    exports: readExports(ts, sourceFile),
    exportsStringConstant: hasExportedStringConstant(ts, sourceFile),
    hasClassNameAttribute: walker.hasClassNameAttribute,
    hasJsx: walker.hasJsx,
    imports: walker.imports,
    lines: countLines(text),
    nodeGlobals: [...walker.nodeGlobals].filter((name) => !walker.declared.has(name)).toSorted(),
    reexports: readReexports(ts, sourceFile),
  };
}

/** One module that a file imports, re-exports from, or loads dynamically. */
export interface ImportFact {
  isTypeOnly: boolean;
  specifier: string;
}

/** The facts that the index derives from one source file. */
export interface SourceFacts {
  /** Browser globals referenced in value position and not declared in the file. */
  browserGlobals: string[];
  directive: 'use client' | 'use server' | undefined;
  /** DOM type names referenced in type position and not declared in the file. */
  domTypes: string[];
  exports: ExportFact[];
  exportsStringConstant: boolean;
  hasClassNameAttribute: boolean;
  hasJsx: boolean;
  imports: ImportFact[];
  lines: number;
  /** Node globals referenced in value position and not declared in the file. */
  nodeGlobals: string[];
  reexports: ReexportFact[];
}

// region | Helpers

/**
 * Browser globals whose use in value position makes a unit `browser`. Names that Node also defines (`URL`, `Blob`) and
 * common identifiers (`Node`, `Element`) are left out.
 */
const BROWSER_GLOBALS = new Set([
  'CustomEvent',
  'DOMParser',
  'FileReader',
  'HTMLButtonElement',
  'HTMLDivElement',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'IntersectionObserver',
  'KeyboardEvent',
  'MouseEvent',
  'MutationObserver',
  'ResizeObserver',
  'SVGSVGElement',
  'alert',
  'document',
  'getComputedStyle',
  'history',
  'localStorage',
  'location',
  'matchMedia',
  'navigator',
  'requestAnimationFrame',
  'sessionStorage',
  'window',
]);

/** DOM type names, beyond the `HTML…Element` and `SVG…Element` families, that mark DOM code in type position. */
const DOM_TYPES = new Set([
  'CSSStyleDeclaration',
  'ClipboardEvent',
  'DOMRect',
  'Document',
  'DocumentFragment',
  'DragEvent',
  'Element',
  'FocusEvent',
  'History',
  'InputEvent',
  'KeyboardEvent',
  'Location',
  'MediaQueryList',
  'MouseEvent',
  'Navigator',
  'Node',
  'PointerEvent',
  'Selection',
  'ShadowRoot',
  'Storage',
  'SubmitEvent',
  'TouchEvent',
  'UIEvent',
  'WheelEvent',
  'Window',
]);

const NODE_GLOBALS = new Set(['Buffer', '__dirname', '__filename', 'process', 'require']);

/** Walks a source file once, collecting its imports, its references to globals, and its JSX markers. */
class SourceWalker {
  readonly browserGlobals = new Set<string>();
  readonly declared = new Set<string>();
  readonly domTypes = new Set<string>();
  hasClassNameAttribute = false;
  hasJsx = false;
  readonly imports: ImportFact[] = [];
  readonly nodeGlobals = new Set<string>();

  private readonly sourceFile: TypeScript.SourceFile;
  private readonly ts: TypeScriptModule;

  constructor(ts: TypeScriptModule, sourceFile: TypeScript.SourceFile) {
    this.ts = ts;
    this.sourceFile = sourceFile;
  }

  /** Visits every node of the file. */
  walk(): void {
    this.visit(this.sourceFile);
  }

  /** Records the facts of one node, then visits its children. */
  private visit(node: TypeScript.Node): void {
    const { ts } = this;
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      this.imports.push({ isTypeOnly: isTypeOnlyImport(ts, node), specifier: node.moduleSpecifier.text });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      this.imports.push({ isTypeOnly: isTypeOnlyExport(ts, node), specifier: node.moduleSpecifier.text });
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] !== undefined &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      this.imports.push({ isTypeOnly: false, specifier: node.arguments[0].text });
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      this.imports.push({ isTypeOnly: true, specifier: node.argument.literal.text });
    }

    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) this.hasJsx = true;
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === 'className') {
      this.hasClassNameAttribute = true;
    }
    if (ts.isIdentifier(node)) this.recordIdentifier(node);
    ts.forEachChild(node, (child) => this.visit(child));
  }

  /** Records an identifier as a declaration, or as a reference to a global by the position in which it appears. */
  private recordIdentifier(node: TypeScript.Identifier): void {
    const { ts } = this;
    const { parent } = node;
    if (isDeclarationName(ts, node)) {
      this.declared.add(node.text);
      return;
    }
    if (isPropertyName(ts, node)) return;
    if (isInTypePosition(ts, node)) {
      if (DOM_TYPES.has(node.text) || /^(HTML|SVG)\w*Element$/.test(node.text)) this.domTypes.add(node.text);
      return;
    }
    if (ts.isTypeOfExpression(parent)) return;
    if (BROWSER_GLOBALS.has(node.text)) this.browserGlobals.add(node.text);
    if (NODE_GLOBALS.has(node.text)) this.nodeGlobals.add(node.text);
  }
}

/** Counts a text's lines, not counting the empty line after a final newline. */
function countLines(text: string): number {
  if (text === '') return 0;
  const count = text.split('\n').length;
  return text.endsWith('\n') ? count - 1 : count;
}

/** Reports whether an identifier is the name that a declaration introduces into the file's scope. */
function isDeclarationName(ts: TypeScriptModule, node: TypeScript.Identifier): boolean {
  const { parent } = node;
  if (
    ts.isVariableDeclaration(parent) ||
    ts.isParameter(parent) ||
    ts.isFunctionDeclaration(parent) ||
    ts.isFunctionExpression(parent) ||
    ts.isClassDeclaration(parent) ||
    ts.isClassExpression(parent) ||
    ts.isInterfaceDeclaration(parent) ||
    ts.isTypeAliasDeclaration(parent) ||
    ts.isEnumDeclaration(parent) ||
    ts.isTypeParameterDeclaration(parent) ||
    ts.isImportClause(parent) ||
    ts.isNamespaceImport(parent) ||
    ts.isImportSpecifier(parent) ||
    ts.isBindingElement(parent)
  ) {
    return parent.name === node;
  }
  return false;
}

/** Reports whether an identifier appears inside a type, as opposed to an expression. */
function isInTypePosition(ts: TypeScriptModule, node: TypeScript.Node): boolean {
  for (let current = node.parent; !ts.isSourceFile(current); current = current.parent) {
    if (ts.isTypeNode(current)) return true;
    if (ts.isExpressionWithTypeArguments(current) && ts.isHeritageClause(current.parent)) {
      return (
        current.parent.token === ts.SyntaxKind.ImplementsKeyword || ts.isInterfaceDeclaration(current.parent.parent)
      );
    }
    if (ts.isExpression(current) || ts.isStatement(current)) return false;
  }
  return false;
}

/** Reports whether an identifier names a property or member rather than referencing a binding. */
function isPropertyName(ts: TypeScriptModule, node: TypeScript.Identifier): boolean {
  const { parent } = node;
  if (ts.isPropertyAccessExpression(parent)) return parent.name === node;
  if (ts.isQualifiedName(parent)) return parent.right === node;
  if (
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent) ||
    ts.isPropertySignature(parent) ||
    ts.isMethodDeclaration(parent) ||
    ts.isMethodSignature(parent) ||
    ts.isGetAccessorDeclaration(parent) ||
    ts.isSetAccessorDeclaration(parent) ||
    ts.isEnumMember(parent) ||
    ts.isJsxAttribute(parent)
  ) {
    return parent.name === node;
  }
  if (ts.isBindingElement(parent)) return parent.propertyName === node;
  return ts.isExportSpecifier(parent) || ts.isLabeledStatement(parent);
}

/** Reports whether an `export … from` statement brings in types alone. */
function isTypeOnlyExport(ts: TypeScriptModule, node: TypeScript.ExportDeclaration): boolean {
  if (node.isTypeOnly) return true;
  const clause = node.exportClause;
  return (
    clause !== undefined &&
    ts.isNamedExports(clause) &&
    clause.elements.length > 0 &&
    clause.elements.every((element) => element.isTypeOnly)
  );
}

/** Reports whether an import declaration brings in types alone. */
function isTypeOnlyImport(ts: TypeScriptModule, node: TypeScript.ImportDeclaration): boolean {
  const clause = node.importClause;
  if (clause === undefined) return false;
  if (clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return true;
  if (clause.name !== undefined) return false;
  const bindings = clause.namedBindings;
  return (
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

/** Returns the directive that a file's first statement states, if any. */
function readDirective(ts: TypeScriptModule, sourceFile: TypeScript.SourceFile): SourceFacts['directive'] {
  const first = sourceFile.statements[0];
  if (first === undefined || !ts.isExpressionStatement(first) || !ts.isStringLiteral(first.expression)) {
    return undefined;
  }
  const { text } = first.expression;
  return text === 'use client' || text === 'use server' ? text : undefined;
}

// endregion | Helpers
