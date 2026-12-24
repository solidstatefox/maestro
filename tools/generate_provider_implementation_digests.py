#!/usr/bin/env python3
"""Generate provider implementation-digest RDF before graph seed archives.

Provider resources are discovered from each SHACL Policies provider.ttl. A
resource qualifies when any rdf:type class is mui:Provider or a transitive
rdfs:subClassOf of mui:Provider. Turtle parsing uses the repository's pinned
N3 dependency so the script does not introduce a separate Python dependency.
"""
from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GRAPH_ROOT = ROOT / "graph"
SHACL_ROOT = GRAPH_ROOT / "shacl-policies"
SOURCE_MANIFEST = GRAPH_ROOT / "manifest.json"
OUTPUT = SHACL_ROOT / "digest.ttl"
OUTPUT_MANIFEST_PATH = "shacl-policies/digest.ttl"

MUI_NS = "gttp://ggg.maestro.ecosys/ns/ui#"
MUI_PROVIDER = MUI_NS + "Provider"
RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type"
RDFS_SUBCLASS = "http://www.w3.org/2000/01/rdf-schema#subClassOf"

# N3 is already an exact, locked application dependency. Parse Turtle with its
# RDF grammar rather than trying to recognize Turtle statements with regexes.
TURTLE_PARSER = r"""
import { readFileSync } from "node:fs";
import { Parser } from "n3";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const payload = JSON.parse(input);
const rdfType = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const subClass = "http://www.w3.org/2000/01/rdf-schema#subClassOf";
const providers = [];
const subclassEdges = [];

function parseFile(file) {
  try {
    return new Parser({ format: "text/turtle" }).parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(file + ": " + (error?.message || String(error)));
  }
}

for (const file of payload.providerFiles) {
  for (const quad of parseFile(file)) {
    if (quad.predicate.value === rdfType &&
        quad.subject.termType === "NamedNode" &&
        quad.object.termType === "NamedNode") {
      providers.push([file, quad.subject.value, quad.object.value]);
    }
  }
}

for (const file of payload.ontologyFiles) {
  for (const quad of parseFile(file)) {
    if (quad.predicate.value === subClass &&
        quad.subject.termType === "NamedNode" &&
        quad.object.termType === "NamedNode") {
      subclassEdges.push([quad.subject.value, quad.object.value]);
    }
  }
}

process.stdout.write(JSON.stringify({ providers, subclassEdges }));
"""


def read_turtle_facts(provider_files: list[Path], ontology_files: list[Path]) -> dict:
    payload = {
        "providerFiles": [str(path) for path in provider_files],
        "ontologyFiles": [str(path) for path in ontology_files],
    }
    try:
        completed = subprocess.run(
            ["node", "--input-type=module", "-e", TURTLE_PARSER],
            cwd=ROOT,
            input=json.dumps(payload),
            text=True,
            capture_output=True,
            check=False,
        )
    except FileNotFoundError as error:
        raise RuntimeError(
            "Node.js is required to parse Turtle with the repository's locked N3 dependency."
        ) from error

    if completed.returncode != 0:
        detail = completed.stderr.strip() or completed.stdout.strip()
        raise RuntimeError("Turtle parsing failed: " + detail)
    try:
        return json.loads(completed.stdout)
    except json.JSONDecodeError as error:
        raise RuntimeError("The Turtle parser returned invalid JSON.") from error


def is_provider_class(class_uri: str, parents: dict[str, set[str]]) -> bool:
    pending = [class_uri]
    visited: set[str] = set()
    while pending:
        current = pending.pop()
        if current == MUI_PROVIDER:
            return True
        if current in visited:
            continue
        visited.add(current)
        pending.extend(parents.get(current, ()))
    return False


def main() -> None:
    manifest = json.loads(SOURCE_MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise ValueError("graph/manifest.json must be a filename-to-graph object.")

    provider_files = sorted(path for path in SHACL_ROOT.rglob("provider.ttl") if path.is_file())
    if not provider_files:
        raise ValueError("No provider.ttl files were found under graph/shacl-policies.")

    for path in provider_files:
        relative = path.relative_to(GRAPH_ROOT).as_posix()
        if manifest.get(relative) != "shacl-policies":
            raise ValueError(
                "Provider source must be registered in graph/manifest.json as shacl-policies: "
                + relative
            )

    ontology_files = sorted(
        (GRAPH_ROOT / name).resolve()
        for name, graph in manifest.items()
        if graph in {"ontology-cache", "shacl-policies"}
        and isinstance(name, str)
        and name.lower().endswith(".ttl")
        and name != OUTPUT_MANIFEST_PATH
    )
    for path in ontology_files:
        if not path.is_file() or not path.is_relative_to(GRAPH_ROOT.resolve()):
            raise ValueError("Missing or out-of-graph Turtle ontology source: " + str(path))

    facts = read_turtle_facts(provider_files, ontology_files)
    parents: dict[str, set[str]] = {}
    for child, parent in facts["subclassEdges"]:
        parents.setdefault(child, set()).add(parent)

    resources_by_file: dict[str, set[str]] = {str(path): set() for path in provider_files}
    for filename, subject, declared_class in facts["providers"]:
        if is_provider_class(declared_class, parents):
            resources_by_file[filename].add(subject)

    digests_by_resource: dict[str, str] = {}
    for path in provider_files:
        resources = resources_by_file[str(path)]
        if not resources:
            raise ValueError(
                "No resource typed mui:Provider or a transitive subclass was found in "
                + path.relative_to(ROOT).as_posix()
            )
        digest = "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()
        for resource in resources:
            previous = digests_by_resource.get(resource)
            if previous is not None and previous != digest:
                raise ValueError(
                    "Provider resource is declared by multiple provider.ttl files with "
                    "different implementation digests: " + resource
                )
            digests_by_resource[resource] = digest

    lines = [
        "# Generated by tools/generate_provider_implementation_digests.py.",
        "# Each digest is the SHA-256 of the provider.ttl source containing the declaration.",
        "@prefix mui: <" + MUI_NS + "> .",
        "",
    ]
    for resource, digest in sorted(digests_by_resource.items()):
        if any(character in resource for character in '<>"{}|\\^\n\r\t '):
            raise ValueError("Provider resource URI cannot be serialized safely as Turtle: " + resource)
        lines.append("<" + resource + "> mui:implementationDigest \"" + digest + "\" .")
    lines.append("")
    output_bytes = "\n".join(lines).encode("utf-8")

    existing_graph = manifest.get(OUTPUT_MANIFEST_PATH)
    if existing_graph not in (None, "shacl-policies"):
        raise ValueError(
            OUTPUT_MANIFEST_PATH + " is already assigned to unexpected graph " + str(existing_graph)
        )
    manifest_changed = existing_graph is None
    if manifest_changed:
        manifest[OUTPUT_MANIFEST_PATH] = "shacl-policies"

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    if not OUTPUT.exists() or OUTPUT.read_bytes() != output_bytes:
        OUTPUT.write_bytes(output_bytes)
    if manifest_changed:
        manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
        SOURCE_MANIFEST.write_bytes(manifest_bytes)

    print(
        "Generated graph/shacl-policies/digest.ttl with "
        + str(len(digests_by_resource))
        + " provider implementation digests from "
        + str(len(provider_files))
        + " provider.ttl files; registered it in graph/manifest.json."
    )


if __name__ == "__main__":
    main()
