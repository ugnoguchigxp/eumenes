"""Build the weather locality index from the Digital Agency's national ABR town master."""

import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

SOURCE = "https://www.digital.go.jp/policies/base_registry_address"
FIELDS = {"lg_code", "pref", "city", "ward", "oaza_cho", "chome", "status_flg", "ablt_date"}


def build(archive: Path, version: str) -> dict:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", version):
        raise ValueError("use the published snapshot date (YYYY-MM-DD)")
    with zipfile.ZipFile(archive) as bundle:
        members = [info for info in bundle.infolist() if info.filename.endswith(".csv")]
        if len(members) != 1 or members[0].file_size > 512 * 1024 * 1024:
            raise ValueError("unexpected national town master archive")
        with bundle.open(members[0]) as stream:
            reader = csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8-sig"))
            if not FIELDS.issubset(reader.fieldnames or ()):
                raise ValueError("unexpected town master columns")
            rows = 0
            municipalities = {}
            names = set()
            for row in reader:
                rows += 1
                if row["status_flg"] != "1" or (row["ablt_date"] and row["ablt_date"] <= version):
                    continue
                code = row["lg_code"]
                prefecture = row["pref"]
                city = row["city"] + row["ward"]
                town = row["oaza_cho"].strip()
                if not re.fullmatch(r"[0-9]{6}", code) or not prefecture or not city:
                    raise ValueError(f"invalid municipality at row {rows}")
                city_key = code[:5]
                location = (prefecture, city)
                if municipalities.setdefault(city_key, location) != location:
                    raise ValueError(f"inconsistent municipality at row {rows}")
                if town:
                    names.add((town, city_key))
                    if row["chome"]:
                        names.add((town + row["chome"], city_key))
    if not 500_000 <= rows <= 1_500_000 or not 100_000 <= len(names) <= 500_000:
        raise ValueError("incomplete national town master")
    digest = hashlib.sha256()
    with archive.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    checksum = digest.hexdigest()
    return {
        "source": SOURCE,
        "version": version,
        "sourceSha256": checksum,
        "sourceRows": rows,
        "municipalities": municipalities,
        "towns": sorted(names),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("version")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    index = build(args.archive, args.version)
    encoded = json.dumps(index, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()
    args.output.write_bytes(gzip.compress(encoded, compresslevel=9, mtime=0))
    print(f"{index['sourceRows']} rows, {len(index['towns'])} locality entries")
