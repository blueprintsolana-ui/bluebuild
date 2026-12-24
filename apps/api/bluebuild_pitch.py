"""Product pages for launched coins.

When a coin launches, the design is snapshotted into a "pitch": the product
images (re-encoded and copied to public storage so links never expire), key
specs, parts, materials, the 3D product model and short marketing copy written
by the configured LLM. The public page at /coin/<mint> renders that snapshot,
and it is the coin's website link on pump.fun unless the creator chose another.

The snapshot is frozen at launch so the page keeps matching the coin even if
the design is edited or deleted later.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
from typing import Any, Callable, Dict, List, Optional

from pydantic import BaseModel, Field

from forma_core.safe_images import UnsafeImageError, fetch_trusted_image, sanitize_inline_image


logger = logging.getLogger(__name__)

MAX_PITCH_IMAGES = 4
PITCH_IMAGE_SIZE = 1600
MAX_PITCH_PARTS = 24


class PitchUseCase(BaseModel):
    title: str = Field(..., description="Two to five words")
    detail: str = Field(..., description="One sentence on how someone uses the product in this situation")


class ProductionEstimate(BaseModel):
    volume: str = Field(..., description="Production run, e.g. '1,000 units' or '10,000 units'")
    unit_cost_usd: float = Field(..., description="Estimated all-in cost per unit in USD at this volume")
    notes: str = Field("", description="Main assumptions in one short sentence")


class PitchCopy(BaseModel):
    tagline: str = Field(..., description="One punchy line under 90 characters")
    pitch: str = Field(..., description="Two or three plain-English sentences on what it is and why it's useful")
    problem: str = Field("", description="The everyday problem it solves, in one or two sentences")
    how_it_works: List[str] = Field(default_factory=list, description="Three to five short steps explaining how it works")
    highlights: List[str] = Field(default_factory=list, description="Three to six short key features")
    use_cases: List[PitchUseCase] = Field(default_factory=list, description="Three to five realistic use cases")
    audience: str = Field("", description="Who it's for, in one sentence")
    target_market: str = Field("", description="Who would buy it and where it would sell, in one or two sentences")
    materials: List[str] = Field(default_factory=list, description="Main materials and finishes, short phrases")
    production_estimates: List[ProductionEstimate] = Field(
        default_factory=list,
        description="Per-unit cost estimates for 1,000 and 10,000 unit runs",
    )
    tooling_cost_usd: Optional[float] = Field(None, description="Estimated one-time tooling cost (moulds, fixtures) in USD")
    manufacturing_notes: List[str] = Field(default_factory=list, description="Two to four notes on how it would be mass produced")


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: Any) -> List[Any]:
    return value if isinstance(value, list) else []


def _text(value: Any, limit: int = 400) -> str:
    return " ".join(str(value or "").split())[:limit]


def _dimensions_label(dimensions: Any) -> Optional[str]:
    values = _dict(dimensions)
    try:
        x, y, z = (float(values[key]) for key in ("x_mm", "y_mm", "z_mm"))
    except (KeyError, TypeError, ValueError):
        return None
    if min(x, y, z) <= 0:
        return None
    return f"{x:g} × {y:g} × {z:g} mm"


def _price(value: Any) -> Optional[float]:
    return round(float(value), 2) if isinstance(value, (int, float)) and not isinstance(value, bool) and value > 0 else None


def _first_sentence(value: Any, limit: int) -> str:
    text = _text(value, 1000)
    end = next((i for i in range(1, len(text) - 1) if text[i] in ".!?" and text[i + 1] == " " and i >= 24), None)
    sentence = text[: end + 1] if end else text
    return sentence if len(sentence) <= limit else sentence[:limit].rsplit(" ", 1)[0].rstrip(" ,;:(") + "…"


def _definitions(ir: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    return {str(_dict(item).get("part_definition_id")): _dict(item) for item in _list(ir.get("part_definitions"))}


def _part_name(item: Dict[str, Any], definitions: Dict[str, Dict[str, Any]]) -> str:
    """Parts in a design point at a shared definition, which is where the readable name lives."""
    source = definitions.get(str(item.get("part_definition_id")), {})
    return _text(item.get("name") or source.get("name") or item.get("part_number") or source.get("part_number"), 80)


def _parts_summary(ir: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Each distinct part with how many, what it costs and why it's there, dearest first."""
    definitions = _definitions(ir)
    grouped: Dict[str, Dict[str, Any]] = {}
    lines = [_dict(line) for line in _list(ir.get("bom"))] or [_dict(item) for item in _list(ir.get("components"))]
    for line in lines:
        source = definitions.get(str(line.get("part_definition_id")), {})
        name = _part_name(line, definitions)
        if not name:
            continue
        quantity = line.get("quantity")
        count = int(quantity) if isinstance(quantity, (int, float)) and quantity >= 1 else 1
        unit = _price(line.get("unit_price")) or _price(source.get("unit_price"))
        cost = _price(line.get("extended_price")) or (round(unit * count, 2) if unit else None)
        entry = grouped.setdefault(
            name, {"name": name, "category": _text(line.get("category") or source.get("category"), 40), "count": 0}
        )
        entry["count"] += count
        if cost:
            entry["cost_usd"] = round(entry.get("cost_usd", 0) + cost, 2)
        why = _first_sentence(line.get("rationale"), 170)
        if why and "why" not in entry:
            entry["why"] = why
    return sorted(grouped.values(), key=lambda entry: (-entry.get("cost_usd", 0), -entry["count"], entry["name"]))[:MAX_PITCH_PARTS]


def snapshot_design(ir: Dict[str, Any], project_id: str) -> Dict[str, Any]:
    """Deterministic, model-free summary of a design for its product page."""
    overview = _dict(ir.get("overview"))
    requirements = _dict(ir.get("requirements"))
    mechanical = _dict(ir.get("mechanical"))
    metadata = _dict(ir.get("assembly_metadata"))
    components = _list(ir.get("components"))
    definitions = _definitions(ir)
    specs = [
        {"label": "Size", "value": _dimensions_label(mechanical.get("render_dimensions"))},
        {"label": "Form", "value": _text(mechanical.get("physical_form"), 120)},
        {"label": "Enclosure", "value": _text(mechanical.get("enclosure_type"), 120)},
        {"label": "Power", "value": _text(requirements.get("power_needs"), 160)},
        {"label": "Operating voltage", "value": f"{requirements['operating_voltage']:g} V"
            if isinstance(requirements.get("operating_voltage"), (int, float)) and requirements["operating_voltage"] > 0 else None},
        {"label": "Parts", "value": str(len(components)) if components else None},
        {"label": "Build steps", "value": str(len(_list(ir.get("assembly")))) if ir.get("assembly") else None},
        {"label": "Difficulty", "value": _text(overview.get("difficulty"), 40)},
    ]
    estimated_cost = overview.get("estimated_cost")
    return {
        "project_id": project_id,
        "title": _text(overview.get("title"), 120),
        "description": _text(overview.get("description"), 1500),
        "category": _text(overview.get("category"), 60),
        "estimated_cost_usd": round(float(estimated_cost), 2) if isinstance(estimated_cost, (int, float)) and estimated_cost > 0 else None,
        "features": [_text(item, 160) for item in _list(requirements.get("requirements"))[:8] if _text(item)],
        "specs": [spec for spec in specs if spec["value"]],
        "parts": _parts_summary(ir),
        "build_steps": [
            _text(_dict(step).get("title"), 90) for step in _list(ir.get("assembly"))[:16] if _text(_dict(step).get("title"))
        ],
        "fabrication": [_text(item, 200) for item in _list(mechanical.get("fabrication_details"))[:6] if _text(item)],
        "subsystems": [
            {"name": _text(_dict(node).get("name"), 80), "purpose": _text(_dict(node).get("purpose"), 200)}
            for node in _list(_dict(_dict(ir.get("system_architecture")).get("root")).get("children"))[:6]
            if _text(_dict(node).get("name"))
        ],
        "product_model": metadata.get("product_model") if isinstance(metadata.get("product_model"), dict) else None,
        "mechanical": {
            key: mechanical.get(key)
            for key in ("physical_form", "enclosure_type", "render_dimensions", "component_placements")
            if mechanical.get(key) is not None
        },
        "components": [
            {
                "ref_des": _dict(item).get("ref_des"),
                "name": _part_name(_dict(item), definitions) or None,
                "category": _dict(item).get("category") or definitions.get(str(_dict(item).get("part_definition_id")), {}).get("category"),
            }
            for item in components[:60]
        ],
    }


def design_image_sources(ir: Dict[str, Any]) -> List[Dict[str, str]]:
    """Generated product views (URL or inline data) in display order, without diagrams."""
    metadata = _dict(ir.get("assembly_metadata"))
    sources: List[Dict[str, str]] = []
    for item in _list(metadata.get("product_visual_sequence")):
        record = _dict(item)
        if str(record.get("view_id") or "").lower() == "diagram":
            continue
        source = record.get("url") or record.get("data")
        if isinstance(source, str) and source:
            sources.append({"source": source, "label": _text(record.get("label") or "Product view", 60)})
    if not sources:
        for key in ("product_image_url", "product_image_data"):
            if isinstance(metadata.get(key), str) and metadata[key]:
                sources.append({"source": metadata[key], "label": "Product view"})
                break
    return sources[:MAX_PITCH_IMAGES]


def copy_pitch_images(
    sources: List[Dict[str, str]],
    put_file: Callable[[str, bytes, str], str],
    key_prefix: str,
) -> List[Dict[str, str]]:
    """Re-encode each image and publish it, so the page never depends on expiring signed links."""
    images: List[Dict[str, str]] = []
    for index, item in enumerate(sources):
        source = item["source"]
        try:
            if source.startswith(("http://", "https://")):
                safe = fetch_trusted_image(source, max_bytes=12 * 1024 * 1024, resize_to=PITCH_IMAGE_SIZE)
            else:
                safe = sanitize_inline_image(source, max_bytes=12 * 1024 * 1024, resize_to=PITCH_IMAGE_SIZE)
        except UnsafeImageError as exc:
            logger.warning("Skipping product page image %s: %s", index, exc)
            continue
        extension = "png" if safe.content_type == "image/png" else "jpg"
        url = put_file(f"{key_prefix}-{index + 1}.{extension}", safe.content, safe.content_type)
        images.append({"url": url, "label": item["label"]})
    return images


def write_pitch_copy(snapshot: Dict[str, Any], coin_name: str, generate: Optional[Callable[[str], PitchCopy]] = None) -> Optional[Dict[str, Any]]:
    """Short product-page copy from the snapshot. Returns None when no model is available."""
    facts = {
        key: snapshot.get(key)
        for key in ("title", "description", "category", "features", "specs", "parts", "fabrication", "subsystems")
    }
    facts["prototype_parts_cost_usd"] = snapshot.get("estimated_cost_usd")
    prompt = f"""
    You are writing a one-page pitch deck for a hardware product idea that now has a community coin named
    {coin_name!r}. Use only the facts below; do not invent capabilities, certifications, partnerships, sales or
    launch dates, and never promise financial returns or mention the coin's price. Write plainly for a general
    audience.

    For production_estimates, estimate the all-in cost per unit (parts at volume pricing, enclosure manufacturing,
    assembly and testing) for runs of 1,000 and 10,000 units, starting from the prototype parts cost and parts list.
    Give a realistic one-time tooling_cost_usd for moulds and fixtures. These are rough engineering estimates, so
    keep the assumptions short and honest.

    Facts:
    {json.dumps(facts, indent=2, ensure_ascii=False)}

    Return PitchCopy.
    """
    try:
        if generate is None:
            from forma_core.llm import build_llm_provider

            provider = build_llm_provider()
            generate = lambda text: provider.generate_structured(text, PitchCopy)  # noqa: E731
        copy = generate(prompt)
    except Exception as exc:
        logger.warning("Product page copy generation failed; using design facts only: %s", exc)
        return None
    return {
        "tagline": _text(copy.tagline, 120),
        "pitch": _text(copy.pitch, 700),
        "highlights": [_text(item, 140) for item in copy.highlights[:6] if _text(item)],
        "use_cases": [
            {"title": _text(item.title, 60), "detail": _text(item.detail, 240)}
            for item in copy.use_cases[:5]
            if _text(item.title)
        ],
        "audience": _text(copy.audience, 240),
        "problem": _text(copy.problem, 400),
        "how_it_works": [_text(item, 200) for item in copy.how_it_works[:5] if _text(item)],
        "target_market": _text(copy.target_market, 400),
        "materials": [_text(item, 100) for item in copy.materials[:6] if _text(item)],
        "production_estimates": [
            {"volume": _text(item.volume, 40), "unit_cost_usd": round(float(item.unit_cost_usd), 2), "notes": _text(item.notes, 200)}
            for item in copy.production_estimates[:3]
            if item.unit_cost_usd and item.unit_cost_usd > 0
        ],
        "tooling_cost_usd": round(float(copy.tooling_cost_usd), 0)
        if isinstance(copy.tooling_cost_usd, (int, float)) and copy.tooling_cost_usd > 0
        else None,
        "manufacturing_notes": [_text(item, 200) for item in copy.manufacturing_notes[:4] if _text(item)],
    }


def build_pitch(
    ir: Dict[str, Any],
    *,
    project_id: str,
    coin_name: str,
    put_file: Callable[[str, bytes, str], str],
    key_prefix: str,
    generate: Optional[Callable[[str], PitchCopy]] = None,
) -> Dict[str, Any]:
    snapshot = snapshot_design(ir, project_id)
    snapshot["images"] = copy_pitch_images(design_image_sources(ir), put_file, key_prefix)
    snapshot["copy"] = write_pitch_copy(snapshot, coin_name, generate)
    snapshot["generated_at"] = dt.datetime.now(dt.timezone.utc).isoformat()
    return snapshot
