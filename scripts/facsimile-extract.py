import json
import requests
import xml.etree.ElementTree as ET
from pathlib import Path

# --------------------------------------------------
# SET ONE OF THESE:
# 1) remote manifest URL
manifest_source = "https://www.loc.gov/item/mss11049011/manifest.json"

# 2) OR local manifest file path
# manifest_source = "SBA_001_manifest.json"
# --------------------------------------------------


def load_manifest(source):
    """Load IIIF manifest from URL or local file."""
    if source.startswith("http://") or source.startswith("https://"):
        response = requests.get(source, timeout=30)
        response.raise_for_status()
        return response.json()
    else:
        with open(source, "r", encoding="utf-8") as f:
            return json.load(f)


def get_canvases(manifest):
    """Support IIIF Presentation API v2."""
    try:
        return manifest["sequences"][0]["canvases"]
    except (KeyError, IndexError):
        raise ValueError("Could not find canvases in manifest['sequences'][0]['canvases'].")


def extract_image_url(canvas):
    """
    Extract a usable image URL from a IIIF v2 canvas.
    Prefer full JPG URL built from image service @id.
    """
    try:
        service_id = canvas["images"][0]["resource"]["service"]["@id"]
        return service_id.rstrip("/") + "/full/full/0/default.jpg"
    except KeyError:
        pass

    try:
        return canvas["images"][0]["resource"]["@id"]
    except KeyError:
        pass

    raise ValueError(f"Could not extract image URL from canvas: {canvas.get('@id', 'unknown')}")


def build_facsimile(canvases):
    """Build EVT-friendly TEI facsimile section."""
    facsimile = ET.Element("facsimile")

    for i, canvas in enumerate(canvases, start=1):
        image_url = extract_image_url(canvas)

        surface = ET.SubElement(facsimile, "surface")
        surface.set("{http://www.w3.org/XML/1998/namespace}id", f"canvas-{i:03d}")

        graphic = ET.SubElement(surface, "graphic")
        graphic.set("url", image_url)

    return facsimile


def prettify(elem, level=0):
    indent = "    "
    lines = []

    attrs = "".join(f' {k}="{v}"' for k, v in elem.attrib.items())
    children = list(elem)

    if not children and not (elem.text and elem.text.strip()):
        lines.append(f"{indent * level}<{elem.tag}{attrs}/>")
        return "\n".join(lines)

    lines.append(f"{indent * level}<{elem.tag}{attrs}>")

    if elem.text and elem.text.strip():
        lines.append(f"{indent * (level + 1)}{elem.text.strip()}")

    for child in children:
        lines.append(prettify(child, level + 1))

    lines.append(f"{indent * level}</{elem.tag}>")
    return "\n".join(lines)


# -------- run --------
manifest = load_manifest(manifest_source)
canvases = get_canvases(manifest)
facsimile = build_facsimile(canvases)

print(prettify(facsimile))