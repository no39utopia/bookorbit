#!/usr/bin/env python3
"""Validate one restored BookOrbit capture before using an empty restore target."""
import hashlib
from pathlib import Path, PurePosixPath
import sys
import tarfile


def main(directory):
    root = Path(directory)
    config = root / "install-config"
    if config.is_symlink() or not config.is_dir():
        sys.exit("Invalid installation configuration directory")
    files = {"database.dump", "media.tar", "manifest.tsv"}
    files.update(f"install-config/{entry.name}" for entry in config.iterdir())
    if len(files) <= 3:
        sys.exit("Missing installation configuration")
    checksums = {}
    for line in (root / "SHA256SUMS").read_text().splitlines():
        digest, path = line.split("  ", 1)
        if path not in files or path in checksums:
            sys.exit("Unexpected or repeated checksum path")
        checksums[path] = digest
    if checksums.keys() != files:
        sys.exit("Incomplete capture checksum list")

    for path, expected in checksums.items():
        file = root / path
        if file.is_symlink() or not file.is_file():
            sys.exit("Non-regular capture payload")
        with file.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                sys.exit(f"Checksum mismatch: {path}")

    manifest = (root / "manifest.tsv").read_text().splitlines()
    if not manifest or manifest[0] != "format\tbookorbit-backup-v1":
        sys.exit("Unsupported capture format")
    roots = {PurePosixPath(line.split("\t", 1)[1].lstrip("/"))
             for line in manifest if line.startswith("media-root\t")}
    if not roots or PurePosixPath(".") in roots:
        sys.exit("Missing or invalid media roots")
    seen = set()
    with tarfile.open(root / "media.tar", "r:") as archive:
        for entry in archive:
            path = PurePosixPath(entry.name)
            if (path.is_absolute() or ".." in path.parts or path in seen
                    or not any(path == base or base in path.parents for base in roots)
                    or not (entry.isfile() or entry.isdir()) or (path in roots and not entry.isdir())):
                sys.exit(f"Unsupported media archive entry: {entry.name!r}")
            seen.add(path)
    if not roots <= seen or (root / "database.dump").stat().st_size == 0:
        sys.exit("Missing media root or empty database dump")
    print(f"Verified database and configuration checksums and {len(seen)} media entries")


if __name__ == "__main__":
    main(sys.argv[1])
