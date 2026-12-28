/**
 * What the answer store's boundary test looks for in a source (answerStoreBoundary.test.ts): collections that outlive
 * a call, and timers in an answer source (a failure pause or retry of its own).
 */
import path from 'node:path';
import ts from 'typescript';

const COLLECTIONS = new Set(['Map', 'WeakMap', 'Set', 'WeakSet']);
/** Calls that put something in an array: an array they are called on keeps what it is given. */
const ARRAY_PUTS = new Set(['push', 'unshift', 'splice']);

export interface HeldCollection {
    file: string;
    name: string;
    kind: string;
    line: number;
}

/** Array methods whose callback runs within the call: a function passed to one does not outlive it. */
const RUN_NOW = new Set(['map', 'filter', 'forEach', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex', 'reduce', 'reduceRight', 'flatMap', 'sort', 'toSorted', 'from']);
const deciding = new Set<ts.Node>();

/**
 * A function that may run after the call that made it: one returned, put in an object, handed to a call that keeps it
 * (a listener, a timer), or a local helper that is itself kept so. A callback run at once (map, filter) and a local
 * helper only used within the call do not.
 */
function outlives(node: ts.Node): boolean {
    if (!ts.isFunctionLike(node)) return false;
    const known = outlived.get(node);
    if (known !== undefined) return known;
    const decided = decideOutlives(node);
    outlived.set(node, decided);
    return decided;
}

const outlived = new WeakMap<ts.Node, boolean>();

function decideOutlives(node: ts.Node): boolean {
    const parent = node.parent;
    if (parent && ts.isCallExpression(parent) && parent.arguments.includes(node as ts.Expression)) {
        return !(ts.isPropertyAccessExpression(parent.expression) && RUN_NOW.has(parent.expression.name.text));
    }
    const named = ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) ? { at: parent as ts.Node, name: parent.name.text }
        : ts.isFunctionDeclaration(node) && node.name ? { at: node as ts.Node, name: node.name.text } : null;
    if (!named) return true;
    if (deciding.has(named.at)) return true;
    deciding.add(named.at);
    try {
        return persists(named.at, named.name);
    } finally {
        deciding.delete(named.at);
    }
}

/** The function (or source file) a node is declared in. */
function scopeOf(node: ts.Node): ts.Node {
    let scope: ts.Node = node.parent;
    while (!ts.isFunctionLike(scope) && !ts.isSourceFile(scope)) scope = scope.parent;
    return scope;
}

/** Whether `name`, declared in `scope`, is used by a function inside it that outlives the call (a closure kept by a factory). */
function keptByClosure(scope: ts.Node, name: string): boolean {
    let found = false;
    const scan = (node: ts.Node, inner: boolean): void => {
        if (found) return;
        if (inner && ts.isIdentifier(node) && node.text === name) { found = true; return; }
        ts.forEachChild(node, child => scan(child, inner || outlives(child)));
    };
    scan(scope, false);
    return found;
}

const persisted = new WeakMap<ts.Node, boolean>();

function persists(declaration: ts.Node, name: string): boolean {
    const known = persisted.get(declaration);
    if (known !== undefined) return known;
    const scope = scopeOf(declaration);
    const decided = ts.isSourceFile(scope) || keptByClosure(scope, name);
    persisted.set(declaration, decided);
    return decided;
}

/** Whether `name` is put into with push / unshift / splice anywhere in `scope`. */
function putInto(scope: ts.Node, name: string): boolean {
    let found = false;
    const scan = (node: ts.Node): void => {
        if (found) return;
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ARRAY_PUTS.has(node.expression.name.text)
            && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === name) { found = true; return; }
        ts.forEachChild(node, scan);
    };
    scan(scope);
    return found;
}

/**
 * Every Map, WeakMap, Set or WeakSet that outlives a call (in a module, a class, an object a factory keeps, or a
 * closure a factory returns), and every array kept that way and put into: the places answers could be cached.
 */
export function findHeldCollections(file: string, source: ts.SourceFile): HeldCollection[] {
    const found: HeldCollection[] = [];
    const at = (node: ts.Node): number => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    const visit = (node: ts.Node): void => {
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && COLLECTIONS.has(node.expression.text)) {
            const kind = node.expression.text;
            const parent = node.parent;
            if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name) && persists(parent, parent.name.text)) found.push({ file, name: parent.name.text, kind, line: at(node) });
            else if (ts.isPropertyDeclaration(parent)) found.push({ file, name: parent.name.getText(source), kind, line: at(node) });
            else if (ts.isPropertyAssignment(parent) && ts.isObjectLiteralExpression(parent.parent)) {
                // A field of an object kept past the call (a record a store holds, a factory's state).
                let holder: ts.Node = parent.parent.parent;
                while (ts.isPropertyAssignment(holder) || ts.isObjectLiteralExpression(holder) || ts.isParenthesizedExpression(holder) || ts.isAsExpression(holder)) holder = holder.parent;
                // An object handed to a call is kept by it as far as the source tells (a request's meta, a store's record).
                const kept = ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name) ? persists(holder, holder.name.text)
                    : ts.isReturnStatement(holder) || ts.isPropertyDeclaration(holder) || ts.isBinaryExpression(holder) || ts.isCallExpression(holder) || ts.isNewExpression(holder) || ts.isArrayLiteralExpression(holder);
                if (kept) found.push({ file, name: parent.name.getText(source), kind, line: at(node) });
            } else if (ts.isParameter(parent) && ts.isIdentifier(parent.name)) {
                // A constructor's parameter property's default (`private records = new Map()`), or any default kept by a closure.
                if (parent.modifiers?.length || persists(parent, parent.name.text)) found.push({ file, name: parent.name.text, kind, line: at(node) });
            } else if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && parent.right === node) {
                const target = parent.left;
                if (ts.isPropertyAccessExpression(target) && target.expression.kind === ts.SyntaxKind.ThisKeyword) found.push({ file, name: target.name.text, kind, line: at(node) });
            }
        }
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isArrayLiteralExpression(node.initializer) && node.initializer.elements.length === 0) {
            const name = node.name.text;
            const scope = scopeOf(node);
            if (persists(node, name) && putInto(scope, name)) found.push({ file, name, kind: 'Array', line: at(node) });
        }
        if (ts.isPropertyDeclaration(node) && node.initializer && ts.isArrayLiteralExpression(node.initializer) && node.initializer.elements.length === 0) {
            found.push({ file, name: node.name.getText(source), kind: 'Array', line: at(node) });
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    // One entry per name in a file: a name kept twice is one place.
    const seen = new Set<string>();
    return found.filter(held => {
        const key = `${held.name}|${held.kind}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/** The name a node goes by in its source: the variable, property or function it is in (for an entry of a list). */
function placeName(node: ts.Node): string {
    for (let at: ts.Node | undefined = node.parent; at; at = at.parent) {
        if ((ts.isVariableDeclaration(at) || ts.isPropertyAssignment(at) || ts.isPropertyDeclaration(at) || ts.isMethodDeclaration(at) || ts.isFunctionDeclaration(at)) && at.name && (ts.isIdentifier(at.name) || ts.isPrivateIdentifier(at.name))) return at.name.text;
    }
    return '(module)';
}

/**
 * Every answerKey call that names no file, as `file#place`: an answer of no one file says by its ask where its
 * versions are (the backend's data keys, a request that names them, a read of a source kept per track), and each such
 * place is listed with how (FILELESS_KEYS).
 */
export function findFilelessKeys(file: string, source: ts.SourceFile): string[] {
    const found = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'answerKey') {
            const parts = node.arguments[0];
            const named = parts && ts.isObjectLiteralExpression(parts) && parts.properties.some(item => item.name && ts.isIdentifier(item.name) && item.name.text === 'file');
            if (!named) found.add(`${file}#${placeName(node)}`);
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found];
}

/** Every place that makes a createLatestAnswers outside the store, as `file#place`: a latest answer per subject, keyed by its caller (LATEST_ANSWERS). */
export function findLatestAnswers(file: string, source: ts.SourceFile): string[] {
    const found = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'createLatestAnswers') found.add(`${file}#${placeName(node)}`);
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found];
}

/**
 * Every answerKey call that names a file but says its version is carried by the ask (`version: { by }`): a file's own
 * answer names its own version and calibration (fileVersion and calibration, or a basis), never leaves it to the ask.
 */
export function findFileKeysWithoutVersion(file: string, source: ts.SourceFile): string[] {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'answerKey') {
            const parts = node.arguments[0];
            if (parts && ts.isObjectLiteralExpression(parts)) {
                const prop = (name: string) => parts.properties.find(item => item.name && ts.isIdentifier(item.name) && item.name.text === name);
                const version = prop('version');
                const by = version && ts.isPropertyAssignment(version) && ts.isObjectLiteralExpression(version.initializer)
                    && version.initializer.properties.some(item => item.name && ts.isIdentifier(item.name) && item.name.text === 'by');
                if (prop('file') && (!version || by)) found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/**
 * The files that declare what the host and the backend answer (the messages a handler takes, the backend's results,
 * the analysis a track is drawn from, the entry screen's publications): a value of a type declared in one of them is
 * a host answer, whatever the variable holding it is called.
 */
export const ANSWER_DECLARATIONS = [
    'src/webview/runtime/common/hostMessaging.ts',
    'src/shared/protocol/backendProtocol.ts',
    'src/shared/protocol/generated/backendProtocolSchema.ts',
    'src/shared/analysis/analysisTypes.ts',
    'src/shared/analysis/entryScan.ts',
    'src/shared/session/comparisonSessionController.ts',
];
/** Calls that put a value into a collection: Map/Set/array. */
const PUTS = new Set(['set', 'add', 'push', 'unshift', 'splice']);
/** Fields of a page element: a text or handler written from a message is shown, not kept. */
const PAGE_FIELDS = new Set(['textContent', 'innerHTML', 'title', 'className', 'onmessage', 'hidden', 'value', 'checked']);
/** An element's data attribute (`el.dataset.x`): written for the page and the tests to read, not kept. */
const isDataAttribute = (node: ts.Expression): boolean => ts.isPropertyAccessExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'dataset';

/** The webview's sources with a type checker, so an answer is known by its type (answerStoreBoundary.test.ts). */
export function answerProgram(repoRoot: string, files: readonly string[], extra: Record<string, string> = {}): ts.Program {
    const options: ts.CompilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], strict: true, esModuleInterop: true, skipLibCheck: true, noEmit: true, types: [] };
    const host = ts.createCompilerHost(options, true);
    const read = host.getSourceFile.bind(host);
    const virtual = new Map(Object.entries(extra).map(([file, text]) => [ts.sys.resolvePath(`${repoRoot}/${file}`), text]));
    host.getSourceFile = (name, version, onError, create) => {
        const text = virtual.get(ts.sys.resolvePath(name));
        return text !== undefined ? ts.createSourceFile(name, text, version, true) : read(name, version, onError, create);
    };
    const fileExists = host.fileExists.bind(host);
    host.fileExists = name => virtual.has(ts.sys.resolvePath(name)) || fileExists(name);
    return ts.createProgram([...files, ...Object.keys(extra)].map(file => `${repoRoot}/${file}`), options, host);
}

/** Whether a type is, extends, holds (an array's items, a union's members, a type's arguments) or is part of a host answer. */
function isAnswerType(type: ts.Type, checker: ts.TypeChecker, answerFiles: ReadonlySet<string>, depth = 0): boolean {
    if (depth > 4) return false;
    const declared = (symbol: ts.Symbol | undefined): boolean => !!symbol?.declarations?.some(item => answerFiles.has(ts.sys.resolvePath(item.getSourceFile().fileName)));
    if (declared(type.aliasSymbol) || declared(type.getSymbol())) return true;
    if (type.isClassOrInterface() && checker.getBaseTypes(type).some(base => isAnswerType(base, checker, answerFiles, depth + 1))) return true;
    if (type.isUnionOrIntersection()) return type.types.some(member => isAnswerType(member, checker, answerFiles, depth + 1));
    const args = [...(type.aliasTypeArguments ?? []), ...(checker.isArrayType(type) || checker.isTupleType(type) || (type.flags & ts.TypeFlags.Object && ((type as ts.ObjectType).objectFlags & ts.ObjectFlags.Reference)) ? checker.getTypeArguments(type as ts.TypeReference) : [])];
    return args.some(arg => isAnswerType(arg, checker, answerFiles, depth + 1));
}

/** Whether an expression reads a host answer: any name in it whose value is of an answer's type (not a function that makes one). */
function readsAnswer(node: ts.Node, checker: ts.TypeChecker, answerFiles: ReadonlySet<string>): boolean {
    let found = false;
    const visit = (inner: ts.Node): void => {
        if (found) return;
        if (ts.isFunctionLike(inner)) return;
        if (ts.isIdentifier(inner) && !(ts.isPropertyAccessExpression(inner.parent) && inner.parent.name === inner) && !(ts.isPropertyAssignment(inner.parent) && inner.parent.name === inner)) {
            const type = checker.getTypeAtLocation(inner);
            if (!type.getCallSignatures().length && isAnswerType(type, checker, answerFiles)) { found = true; return; }
        }
        ts.forEachChild(inner, visit);
    };
    visit(node);
    return found;
}

/**
 * Every write of a host answer outside the store, known by its type (ANSWER_DECLARATIONS), whatever its names: into a
 * field of an object (`record.range = { … msg … }`, `target[i].spectrogram = channel.spectrogram`), as `file#target`,
 * or into a `let` that outlives the call (a module's, or a closure's a factory keeps), as `file#let name`. A class's
 * own fields (`this.x`) are its state and found as collections.
 */
export function findAnswerWrites(file: string, source: ts.SourceFile, checker: ts.TypeChecker, answerFiles: ReadonlySet<string>): string[] {
    const found = new Set<string>();
    const lets = new Map<ts.Node, string>();
    const visitLets = (node: ts.Node): void => {
        if (ts.isVariableDeclarationList(node) && node.flags & ts.NodeFlags.Let) {
            for (const declaration of node.declarations) if (ts.isIdentifier(declaration.name) && persists(declaration, declaration.name.text)) {
                const symbol = checker.getSymbolAtLocation(declaration.name);
                const decl = symbol?.valueDeclaration;
                if (decl) lets.set(decl, declaration.name.text);
                if (declaration.initializer && readsAnswer(declaration.initializer, checker, answerFiles)) found.add(`${file}#let ${declaration.name.text}`);
            }
        }
        ts.forEachChild(node, visitLets);
    };
    visitLets(source);
    /** Whether a collection a value is put into outlives the call: a field of an object, or a variable kept (persists). */
    const keptReceiver = (receiver: ts.Expression): boolean => {
        // The store's own (createAnswerStore, createLatestAnswers): that is where answers go.
        const type = checker.getTypeAtLocation(receiver);
        const symbol = type.aliasSymbol ?? type.getSymbol();
        if (symbol?.declarations?.some(item => /(answer(Store|Types)|shared\/answers\/latestAnswers)\.ts$/.test(item.getSourceFile().fileName))) return false;
        // A field of an object (a class's own `this.x` too): kept with the object.
        if (ts.isPropertyAccessExpression(receiver) || ts.isElementAccessExpression(receiver)) return true;
        if (!ts.isIdentifier(receiver)) return false;
        const declaration = checker.getSymbolAtLocation(receiver)?.valueDeclaration;
        return !!declaration && (ts.isVariableDeclaration(declaration) || ts.isParameter(declaration)) && ts.isIdentifier(declaration.name) && persists(declaration, declaration.name.text);
    };
    const visit = (node: ts.Node): void => {
        // A collection kept past the call that is given an answer (`pending.results.set(path, result)`, `kept.push(msg)`).
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && PUTS.has(node.expression.name.text)
            && node.arguments.some(arg => readsAnswer(arg, checker, answerFiles)) && keptReceiver(node.expression.expression)) {
            found.add(`${file}#${node.expression.expression.getText(source)}.${node.expression.name.text}`);
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && readsAnswer(node.right, checker, answerFiles)) {
            const left = node.left;
            if ((ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left)) && left.expression.kind !== ts.SyntaxKind.ThisKeyword) {
                const field = ts.isPropertyAccessExpression(left) ? left.name.text : '';
                if (!PAGE_FIELDS.has(field) && !isDataAttribute(left)) found.add(`${file}#${left.getText(source)}`);
            } else if (ts.isIdentifier(left)) {
                const decl = checker.getSymbolAtLocation(left)?.valueDeclaration;
                const name = decl && lets.get(decl);
                if (name) found.add(`${file}#let ${name}`);
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found];
}

/** The page's and Node's ways to run something later: a timer, a frame, an idle callback. */
const SCHEDULERS = new Set(['setTimeout', 'setInterval', 'requestAnimationFrame', 'setImmediate', 'requestIdleCallback']);
/** The store's and the full-data layer's makers: a file that calls one keeps or reads answers (an answer source). */
const ANSWER_MAKERS: Record<string, ReadonlySet<string>> = {
    'answerStore.ts': new Set(['createAnswerStore', 'createFailureHold', 'createAnswerSlot', 'createRequestClock']),
    'fullRead.ts': new Set(['fetchedSource', 'fullSource']),
};

/** The declaration a call or reference resolves to, through aliases (an import, `const later = setTimeout`). */
function declarationsOf(node: ts.Node, checker: ts.TypeChecker): readonly ts.Declaration[] {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.declarations ?? [];
}

/** Whether a declaration is one of the platform's schedulers (declared in a library's .d.ts, not in the project). */
const isScheduler = (declaration: ts.Declaration): boolean => {
    const name = ts.getNameOfDeclaration(declaration);
    return !!name && ts.isIdentifier(name) && SCHEDULERS.has(name.text) && declaration.getSourceFile().isDeclarationFile;
};

/**
 * Whether the file is an answer source: it calls a maker of answerStore.ts (createAnswerStore, createFailureHold,
 * createAnswerSlot, createRequestClock) or of fullRead.ts (fetchedSource, and fullSource('fetched', …): full data
 * the backend holds), known by what the call resolves to, not by how it is spelled here.
 */
export function isAnswerSource(source: ts.SourceFile, checker: ts.TypeChecker): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
        if (found) return;
        if (ts.isCallExpression(node)) {
            const declaration = checker.getResolvedSignature(node)?.declaration;
            const name = declaration && ts.getNameOfDeclaration(declaration);
            const makers = declaration ? ANSWER_MAKERS[path.basename(declaration.getSourceFile().fileName)] : undefined;
            if (makers && name && ts.isIdentifier(name) && makers.has(name.text)) {
                const first = node.arguments[0];
                const fetched = name.text !== 'fullSource' || (!!first && ts.isStringLiteralLike(first) && first.text === 'fetched');
                if (fetched && declaration.getSourceFile() !== source) { found = true; return; }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/**
 * Every place in a file that schedules work for later with the platform's timers (setTimeout, setInterval,
 * requestAnimationFrame, setImmediate, requestIdleCallback), as `file:line`, known by what the call or reference
 * resolves to (the library's declaration), whatever it is called here: `setTimeout(…)`, `window.setTimeout(…)`,
 * `const later = globalThis.setTimeout; later(…)`, a destructured or imported alias. In an answer source, such a call
 * is a failure pause or wake of its own: when a failure is asked again is the store's (whenFailureEnds).
 */
export function findScheduling(file: string, source: ts.SourceFile, checker: ts.TypeChecker): string[] {
    const found = new Set<string>();
    const at = (node: ts.Node): string => `${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`;
    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const declaration = checker.getResolvedSignature(node)?.declaration;
            if (declaration && !ts.isJSDocSignature(declaration) && isScheduler(declaration)) found.add(at(node));
        }
        // A reference to a scheduler as a value (to call it later under another name, or hand it on).
        if ((ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) && !(node.parent && ts.isTypeQueryNode(node.parent)) && !ts.isTypeReferenceNode(node.parent)
            && !(ts.isQualifiedName(node.parent)) && declarationsOf(node, checker).some(isScheduler)) found.add(at(node));
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found];
}
