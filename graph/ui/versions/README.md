# Versioned Maestro UI graph archive

This directory contains immutable source-derived UI graph snapshots. Files are named by the exact source commit from which their RDF was generated:

- prototype-<40-character-commit-sha>.ttl — accepted main snapshot or feature merge-base.
- candidate-<40-character-commit-sha>.ttl — feature branch candidate.

The source commit SHA is intentionally not stored inside the RDF. The filename is the external association key, and the process importing/retrieving the graph must attach it to the Git commit identified by that filename. The later commit that stores the file is not the source revision represented by the graph.

Snapshots are immutable. Never overwrite or delete a previous version. main is the sole approval authority; a merged PR advances the approved UI baseline. Feature candidates compare against the merge-base with main.