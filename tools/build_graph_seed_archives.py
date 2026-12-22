#!/usr/bin/env python3
"""Generate deterministic per-graph RDF tar.gz assets in graph/ for Maestro."""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import tarfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
GRAPH_ROOT = ROOT / "graph"
SOURCE_MANIFEST = GRAPH_ROOT / "manifest.json"
DIGEST_MANIFEST = GRAPH_ROOT / "digests.json"
SINKS = {
    "builder": "builder.tar.gz",
    "graphs": "graphs.tar.gz",
    "ontology-cache": "ontology/cache.tar.gz",
    "otc-transcoders": "otc/transcoders.tar.gz",
    "shacl-policies": "shacl/policies.tar.gz",
    "state-machines": "state-machines.tar.gz",
    "tensor": "tensor.tar.gz",
}
RDF_SUFFIXES = {".ttl", ".nt", ".n3", ".trig", ".nq", ".n4", ".rdf", ".rdfs", ".owl", ".xml"}


def digest(data: bytes) -> str:
    return "sha256:" + hashlib.sha256(data).hexdigest()


def source_groups() -> dict[str, list[tuple[str, Path]]]:
    manifest = json.loads(SOURCE_MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict) or not manifest:
        raise ValueError("graph/manifest.json must be a non-empty RDF filename-to-graph object.")

    root = GRAPH_ROOT.resolve()
    groups = {graph: [] for graph in SINKS}
    for name, graph in manifest.items():
        if not isinstance(name, str) or not isinstance(graph, str):
            raise ValueError("Every graph manifest entry must map a filename to a graph key.")
        rel = PurePosixPath(name)
        if (not name or str(rel) != name or rel.is_absolute()
                or any(part in ("", ".", "..") for part in rel.parts)
                or not all(part and all(ch.isalnum() or ch in "._-" for ch in part) for part in rel.parts)
                or rel.name == "manifest.json" or rel.suffix.lower() not in RDF_SUFFIXES):
            raise ValueError("Unsafe or non-RDF source path in graph/manifest.json: " + name)
        if graph not in groups:
            raise ValueError("Unknown graph destination in graph/manifest.json: " + graph)
        if len(name.encode("utf-8")) > 100:
            raise ValueError("Source path exceeds the USTAR filename field: " + name)
        source = (GRAPH_ROOT / Path(*rel.parts)).resolve()
        if not source.is_relative_to(root) or not source.is_file():
            raise ValueError("Missing or out-of-tree RDF source: " + name)
        groups[graph].append((name, source))

    for graph, entries in groups.items():
        if not entries:
            raise ValueError("No RDF resources are assigned to graph " + graph)
        entries.sort(key=lambda item: item[0])
    return groups


def build_archive(entries: list[tuple[str, Path]]) -> bytes:
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", filename="", mtime=0, compresslevel=9) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", format=tarfile.USTAR_FORMAT) as archive:
            for name, source in entries:
                content = source.read_bytes()
                info = tarfile.TarInfo(name=name)
                info.size = len(content)
                info.mode = 0o644
                info.uid = 0
                info.gid = 0
                info.uname = "maestro"
                info.gname = "maestro"
                info.mtime = 0
                archive.addfile(info, io.BytesIO(content))

    data = buffer.getvalue()
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        members = archive.getmembers()
        if [member.name for member in members] != [name for name, _ in entries]:
            raise RuntimeError("Archive member verification failed.")
        for member, (name, source) in zip(members, entries, strict=True):
            extracted = archive.extractfile(member)
            if extracted is None or extracted.read() != source.read_bytes():
                raise RuntimeError("Archive byte verification failed for " + name)
    return data


def main() -> None:
    groups = source_groups()
    archive_records: dict[str, dict[str, object]] = {}

    for graph, filename in SINKS.items():
        entries = groups[graph]
        data = build_archive(entries)
        with gzip.GzipFile(fileobj=io.BytesIO(data), mode="rb") as stream:
            uncompressed_bytes = len(stream.read())
        target = GRAPH_ROOT / filename
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists() or target.read_bytes() != data:
            target.write_bytes(data)
        archive_records[filename] = {
            "graph": graph,
            "file": filename,
            "digest": digest(data),
            "sourceFileCount": len(entries),
            "compressedBytes": len(data),
            "uncompressedBytes": uncompressed_bytes,
        }
        print(graph + ": " + str(len(entries)) + " RDF files -> graph/" + filename
              + " (" + str(len(data)) + " bytes)")

    payload: dict[str, object] = {"version": 1, "archives": archive_records}
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    payload["manifestDigest"] = digest(canonical)
    manifest_bytes = (json.dumps(payload, indent=2, sort_keys=True) + "\n").encode("utf-8")
    if not DIGEST_MANIFEST.exists() or DIGEST_MANIFEST.read_bytes() != manifest_bytes:
        DIGEST_MANIFEST.write_bytes(manifest_bytes)
    print("Generated and byte-verified seven deterministic graph archives and graph/digests.json.")


if __name__ == "__main__":
    main()
