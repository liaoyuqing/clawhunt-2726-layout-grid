#!/usr/bin/env python3
"""Extract text from the Figma-exported specification PDF for evidence checks.

The legacy PDF builder writes uncompressed ASCII and needs no dependency. A real
Figma export embeds fonts and Chinese text, so this helper uses PyMuPDF (import
fitz) and falls back to pypdf when available. The repository keeps a committed
text sidecar whose PDF SHA-256 binding lets the standard-library checks read the
same extracted text on a machine without either package.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path


def _open_with_fitz(path):
    import fitz  # type: ignore

    doc = fitz.open(str(path))
    pages = [page.get_text("text") for page in doc]
    metadata = {str(k): str(v) for k, v in (doc.metadata or {}).items() if v not in (None, "")}
    doc.close()
    result = (pages, metadata, "PyMuPDF")
    return result


def _open_with_pypdf(path):
    from pypdf import PdfReader  # type: ignore

    reader = PdfReader(str(path))
    pages = [page.extract_text() or "" for page in reader.pages]
    metadata = {}
    if reader.metadata:
        metadata = {str(k): str(v) for k, v in reader.metadata.items() if v is not None}
    return pages, metadata, "pypdf"


def extract_pages(path):
    """Return one extracted text string per PDF page.

    Raises RuntimeError when neither PyMuPDF nor pypdf is installed, or when the
    PDF cannot be parsed. No check falls back to pretending that text was read.
    """
    errors = []
    try:
        return _open_with_fitz(path)[0]
    except ImportError as exc:
        errors.append(f"PyMuPDF unavailable: {exc}")
    except Exception as exc:
        errors.append(f"PyMuPDF failed: {exc}")
    try:
        return _open_with_pypdf(path)[0]
    except ImportError as exc:
        errors.append(f"pypdf unavailable: {exc}")
    except Exception as exc:
        errors.append(f"pypdf failed: {exc}")
    raise RuntimeError("cannot extract PDF text: " + "; ".join(errors))


def probe(path):
    path = Path(path)
    data = path.read_bytes()
    errors = []
    pages = metadata = None
    extraction = None
    try:
        pages, metadata, extraction = _open_with_fitz(path)
    except ImportError as exc:
        errors.append(f"PyMuPDF unavailable: {exc}")
    except Exception as exc:
        errors.append(f"PyMuPDF failed: {exc}")
    if pages is None:
        try:
            pages, metadata, extraction = _open_with_pypdf(path)
        except ImportError as exc:
            errors.append(f"pypdf unavailable: {exc}")
        except Exception as exc:
            errors.append(f"pypdf failed: {exc}")
    if pages is None:
        raise RuntimeError("cannot probe PDF: " + "; ".join(errors))
    texts = [re.sub(r"\s+", " ", text).strip() for text in pages]
    joined = "\n".join(texts)
    cjk = len(re.findall(r"[\u3400-\u9fff]", joined))
    image_counts = []
    try:
        import fitz  # type: ignore

        doc = fitz.open(str(path))
        image_counts = [len(page.get_images(full=True)) for page in doc]
        producer = doc.metadata.get("producer", "") if doc.metadata else ""
        creator = doc.metadata.get("creator", "") if doc.metadata else ""
        doc.close()
    except Exception:
        producer = metadata.get("producer", "") if metadata else ""
        creator = metadata.get("creator", "") if metadata else ""
    return {
        "schema": "clawhunt-2726-pdf-probe/1",
        "file": path.name,
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest().upper(),
        "header": data[:8].decode("latin-1", "replace"),
        "extraction": extraction,
        "metadata": metadata or {},
        "producer": producer,
        "creator": creator,
        "page_count": len(pages),
        "pages": [{"number": i + 1, "chars": len(text), "text": text} for i, text in enumerate(texts)],
        "text_chars": len(joined),
        "cjk_chars": cjk,
        "has_cjk": cjk > 0,
        "image_counts": image_counts,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pdf", nargs="?", default="spec/grid-spec.pdf")
    parser.add_argument("--out", help="write the hash-bound PDF text sidecar JSON to this path")
    parser.add_argument("--quiet", action="store_true", help="print a short summary instead of JSON")
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    result = probe(args.pdf)
    payload = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    if args.out:
        # The committed text sidecar is consumed by the standard-library checks,
        # which look up `pdf_sha256`; keep the raw probe field as well. Stdout
        # remains the raw probe report (with `sha256`) used by the Node checker.
        sidecar = dict(result)
        sidecar["pdf_sha256"] = result["sha256"]
        sidecar_payload = json.dumps(sidecar, ensure_ascii=False, indent=2) + "\n"
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(sidecar_payload, encoding="utf-8")
    if args.quiet:
        print(f"pdf={result['file']} pages={result['page_count']} cjk={result['cjk_chars']} producer={result['producer'] or '-'} bytes={result['bytes']}")
    else:
        print(payload, end="")


if __name__ == "__main__":
    raise SystemExit(main())
