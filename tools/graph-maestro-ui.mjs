import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { Writer, DataFactory } from "n3";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { namedNode, literal, quad, defaultGraph } = DataFactory;
const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}
function options(name) {
  const values = [];
  for (let i = 0; i < args.length; i++) if (args[i] === name && args[i + 1]) values.push(args[++i]);
  return values;
}
const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const scopedFiles = options("--file").map(value => value.replaceAll("\\\\", "/"));
const sourceRevision = option("--source-revision") || process.env.GITHUB_SHA || "";
const explicitOutput = option("--output");
const NS = {
  ui: "https://maestro.openlinksw.com/ontology/ui#",
  base: "https://maestro.openlinksw.com/ui/",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  owl: "http://www.w3.org/2002/07/owl#",
  xsd: "http://www.w3.org/2001/XMLSchema#",
  schema: "https://schema.org/",
  dct: "http://purl.org/dc/terms/",
  prov: "http://www.w3.org/ns/prov#",
  void: "http://rdfs.org/ns/void#",
};
const out = explicitOutput
  ? path.resolve(ROOT, explicitOutput)
  : args.includes("--candidate")
    ? path.join(ROOT, "graph/ui/candidate/maestro-ui.ttl")
    : path.join(ROOT, "graph/ui/maestro-ui.ttl");
const check = args.includes("--check");
const selectedFiles = scopedFiles.length
  ? scopedFiles.map(value => path.resolve(ROOT, value)).filter(file => fs.existsSync(file) && fs.statSync(file).isFile())
  : null;
if (scopedFiles.length && selectedFiles.length !== scopedFiles.length) {
  const missing = scopedFiles.filter(value => !fs.existsSync(path.resolve(ROOT, value)));
  throw new Error("Missing scoped UI graph source files: " + missing.join(", "));
}
const quads = [];
const q = (s, p, o) => quads.push(quad(namedNode(s), namedNode(p), o, defaultGraph()));
const uri = (base, value) => base + encodeURIComponent(value);
const ui = (term) => NS.ui + term;
const rel = (from, to) => path.relative(ROOT, path.resolve(from, to)).replaceAll("\\", "/");

function walkFiles(dir, extension, result = []) {
  if (!fs.existsSync(dir)) return result;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, extension, result);
    else if (entry.isFile() && full.endsWith(extension)) result.push(full);
  }
  return result;
}
function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, child => visit(child, fn));
}
function hasJsx(node) {
  let found = false;
  const scan = current => {
    if (found) return;
    if (ts.isJsxElement(current) || ts.isJsxSelfClosingElement(current)) { found = true; return; }
    ts.forEachChild(current, scan);
  };
  scan(node);
  return found;
}
function componentName(node) {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) return node.name.text;
  return null;
}
function componentUri(file, name) {
  return uri(NS.base + "component/", rel(ROOT, file)) + "#" + encodeURIComponent(name);
}
function resolveModule(file, specifier) {
  let candidate = specifier.startsWith("@/")
    ? path.join(SRC, specifier.slice(2))
    : path.resolve(path.dirname(file), specifier);
  const options = [candidate, ...[".tsx", ".ts", ".jsx", ".js"].map(ext => candidate + ext),
    ...["index.tsx", "index.ts", "index.jsx", "index.js"].map(name => path.join(candidate, name))];
  return options.find(p => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}
function attrValue(attribute, source) {
  const initializer = attribute.initializer;
  if (!initializer) return "true";
  if (ts.isStringLiteral(initializer) || ts.isJsxText(initializer)) return initializer.text;
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    return initializer.expression.getText(source);
  }
  return initializer.getText(source);
}
function declaredUriId(opening) {
  for (const attribute of opening.attributes.properties) {
    if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name) || attribute.name.text !== "id") continue;
    const initializer = attribute.initializer;
    const value = ts.isStringLiteral(initializer) ? initializer.text
      : ts.isJsxExpression(initializer) && initializer.expression && ts.isStringLiteral(initializer.expression)
        ? initializer.expression.text : null;
    if (!value || !/^[A-Za-z][A-Za-z0-9+.-]*:[^\s]+$/.test(value)) continue;
    try { new URL(value); return value; } catch { /* Not an absolute URI. */ }
  }
  return null;
}
function relevantAttribute(name) {
  return name === "id" || name === "role" || name === "title" || name === "type" ||
    name === "variant" || name === "size" || name === "name" || name === "value" ||
    name === "href" || name === "disabled" || name === "hidden" || name === "tabIndex" ||
    name === "asChild" || name === "style" || name.startsWith("aria-") || name.startsWith("data-");
}
function stringLiterals(node, values = []) {
  if (!node) return values;
  if (ts.isStringLiteralLike(node) || ts.isNoSubstitutionTemplateLiteral(node)) values.push(node.text);
  ts.forEachChild(node, child => stringLiterals(child, values));
  return values;
}
function addClass(instance, token) {
  if (!token || token.length > 300 || /\\s/.test(token)) return;
  const cls = uri(NS.base + "css-class/", token);
  q(cls, NS.rdf + "type", namedNode(ui("CSSClass")));
  q(cls, ui("classToken"), literal(token));
  q(instance, ui("usesCssClass"), namedNode(cls));
}

const files = selectedFiles
  ? selectedFiles.filter(file => file.endsWith(".tsx")).sort()
  : walkFiles(SRC, ".tsx");
const cssFiles = selectedFiles
  ? selectedFiles.filter(file => file.endsWith(".css")).sort()
  : walkFiles(SRC, ".css");
if (selectedFiles && selectedFiles.some(file => !file.endsWith(".tsx") && !file.endsWith(".css"))) {
  throw new Error("--file accepts only .tsx and .css source paths.");
}
const componentIndex = new Map();
const importsByFile = new Map();
const fileAsts = new Map();

for (const file of files) {
  const text = fs.readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  fileAsts.set(file, source);
  const relative = rel(ROOT, file);
  const fileUri = uri(NS.base + "source/", relative);
  q(fileUri, NS.rdf + "type", namedNode(NS.schema + "SoftwareSourceCode"));
  q(fileUri, NS.schema + "name", literal(relative));
  q(fileUri, ui("sourcePath"), literal(relative));

  const importMap = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const target = resolveModule(file, statement.moduleSpecifier.text);
    if (!target || !statement.importClause) continue;
    const bindings = statement.importClause.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        importMap.set(element.name.text, { target, imported: (element.propertyName || element.name).text });
      }
    }
    if (statement.importClause.name) importMap.set(statement.importClause.name.text, { target, imported: "default" });
  }
  importsByFile.set(file, importMap);

  const declarations = [];
  visit(source, node => {
    if (!ts.isFunctionDeclaration(node) && !ts.isVariableDeclaration(node)) return;
    const name = componentName(node);
    if (!name || !/^[A-Z]/.test(name) || !hasJsx(node)) return;
    const defUri = componentUri(file, name);
    const start = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    declarations.push({ node, name, uri: defUri });
    componentIndex.set(file + "#" + name, defUri);
    q(defUri, NS.rdf + "type", namedNode(ui("ComponentDefinition")));
    q(defUri, ui("componentName"), literal(name));
    q(defUri, ui("sourceFile"), namedNode(fileUri));
    q(defUri, ui("sourceStartLine"), literal(String(start), namedNode(NS.xsd + "integer")));
  });

  let ordinal = 0;
  const owners = declarations.slice().sort((a, b) => a.node.getStart(source) - b.node.getStart(source));
  const walk = (node, owner, parentInstance) => {
    const declaration = owners.find(item => item.node === node);
    if (declaration) { owner = declaration; parentInstance = null; }
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const tag = opening.tagName.getText(source);
      const declaredId = declaredUriId(opening);
      const instance = declaredId || (uri(NS.base + "instance/", relative) + "#jsx-" + (++ordinal));
      const line = source.getLineAndCharacterOfPosition(opening.getStart(source)).line + 1;
      if (declaredId) q(instance, ui("declaredIdValue"), literal(declaredId));
      q(instance, NS.rdf + "type", namedNode(ui("ComponentInstance")));
      q(instance, ui("elementName"), literal(tag));
      q(instance, ui("sourceFile"), namedNode(fileUri));
      q(instance, ui("sourceLine"), literal(String(line), namedNode(NS.xsd + "integer")));
      if (owner) q(instance, ui("ownedBy"), namedNode(owner.uri));
      if (parentInstance) q(instance, ui("childOf"), namedNode(parentInstance));
      else if (owner) q(owner.uri, ui("rootElement"), namedNode(instance));

      const tagUri = uri(NS.base + "component-type/", tag);
      q(tagUri, NS.rdf + "type", namedNode(ui("ComponentType")));
      q(tagUri, ui("elementName"), literal(tag));
      q(instance, ui("componentType"), namedNode(tagUri));

      for (const attribute of opening.attributes.properties) {
        if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) continue;
        const name = attribute.name.text;
        const value = attrValue(attribute, source);
        if (name === "className" || name === "class") {
          q(instance, ui("classNameExpression"), literal(value));
          const tokens = stringLiterals(attribute.initializer).flatMap(s => s.split(/\s+/));
          if (ts.isStringLiteral(attribute.initializer)) tokens.push(...attribute.initializer.text.split(/\s+/));
          for (const token of new Set(tokens)) addClass(instance, token);
        } else if (relevantAttribute(name)) {
          const attrUri = instance + "#attribute-" + encodeURIComponent(name);
          q(attrUri, NS.rdf + "type", namedNode(ui("JSXAttribute")));
          q(attrUri, ui("attributeName"), literal(name));
          q(attrUri, ui("attributeValue"), literal(value));
          q(instance, ui("hasAttribute"), namedNode(attrUri));
        }
      }
      if (ts.isJsxElement(node)) {
        for (const child of node.children) walk(child, owner, instance);
      }
      return;
    }
    ts.forEachChild(node, child => walk(child, owner, parentInstance));
  };
  for (const statement of source.statements) walk(statement, null, null);
}

// Resolve imported component references after every component definition is indexed.
for (const [file, source] of fileAsts) {
  const importMap = importsByFile.get(file);
  const declarations = [];
  visit(source, node => {
    if ((ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) && componentName(node) && hasJsx(node)) {
      declarations.push({ node, uri: componentUri(file, componentName(node)) });
    }
  });
  for (const { node, uri: owner } of declarations) {
    visit(node, child => {
      if (!ts.isJsxElement(child) && !ts.isJsxSelfClosingElement(child)) return;
      const tag = child.openingElement ? child.openingElement.tagName : child.tagName;
      if (!ts.isIdentifier(tag)) return;
      const ref = importMap.get(tag.text);
      if (!ref) return;
      const target = componentIndex.get(ref.target + "#" + ref.imported);
      if (target) q(owner, ui("invokesComponent"), namedNode(target));
    });
  }
}

// CSS source graph: checked-in stylesheets, selectors, declarations, and class targets.
for (const cssFile of cssFiles) {
  const relative = rel(ROOT, cssFile);
  const stylesheet = uri(NS.base + "stylesheet/", relative);
  q(stylesheet, NS.rdf + "type", namedNode(ui("Stylesheet")));
  q(stylesheet, NS.schema + "name", literal(relative));
  const text = fs.readFileSync(cssFile, "utf8");
  const rules = /([^{}]+)\{([^{}]*)\}/g;
  let match, index = 0;
  while ((match = rules.exec(text))) {
    const selector = match[1].replace(/\/\*[\s\S]*?\*\//g, "").trim();
    if (!selector || selector.startsWith("@")) continue;
    const rule = stylesheet + "#rule-" + (++index);
    q(rule, NS.rdf + "type", namedNode(ui("CSSRule")));
    q(rule, ui("selector"), literal(selector));
    q(rule, ui("declarations"), literal(match[2].trim()));
    q(stylesheet, ui("hasRule"), namedNode(rule));
    for (const token of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
      const cls = uri(NS.base + "css-class/", token[1]);
      q(cls, NS.rdf + "type", namedNode(ui("CSSClass")));
      q(cls, ui("classToken"), literal(token[1]));
      q(rule, ui("targetsCssClass"), namedNode(cls));
    }
  }
}

const dataset = uri(NS.base, "dataset/maestro-ui");
q(dataset, NS.rdf + "type", namedNode(NS.void + "Dataset"));
q(dataset, NS.dct + "title", literal("Maestro UI source graph"));
q(dataset, NS.dct + "description", literal("Source-derived component definitions, JSX composition, attributes, CSS classes, stylesheets, and CSS rules."));
q(dataset, ui("extractionScope"), literal(selectedFiles
  ? "Explicit source scope: " + scopedFiles.join(", ") + ". JSX nodes are source templates, not runtime repetitions."
  : "All TSX files under src/ and all CSS files under src/. JSX nodes are source templates, not runtime repetitions."));
q(dataset, ui("generatedBy"), namedNode(uri(NS.base, "generator/typescript-ast-v2")));
if (sourceRevision) q(dataset, ui("sourceRevision"), literal(sourceRevision));
q(dataset, ui("sourceFileCount"), literal(String(files.length + cssFiles.length), namedNode(NS.xsd + "integer")));

const writer = new Writer({ prefixes: {
  rdf: NS.rdf, rdfs: NS.rdfs, owl: NS.owl, xsd: NS.xsd,
  schema: NS.schema, dcterms: NS.dct, prov: NS.prov, void: NS.void,
  ui: NS.ui, "maestro-ui": NS.base,
}});
const turtle = await new Promise((resolve, reject) => {
  writer.addQuads(quads);
  writer.end((error, result) => error ? reject(error) : resolve(result));
});
if (check) {
  if (!fs.existsSync(out) || fs.readFileSync(out, "utf8") !== turtle) {
    console.error("Maestro UI graph is stale. Run npm.cmd run ui:graph.");
    process.exitCode = 1;
  } else console.log("Maestro UI graph is current.");
} else {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, turtle, "utf8");
  console.log("Wrote " + path.relative(ROOT, out) + " (" + quads.length + " triples, " + files.length + " TSX and " + cssFiles.length + " CSS files; source revision " + (sourceRevision || "unspecified") + ").");
}
