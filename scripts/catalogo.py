"""Optimiza las fotos originales agrupadas y genera el catálogo en español."""
import hashlib
import json
import re
import unicodedata
from pathlib import Path

from PIL import Image, ImageOps

PROJECT = Path(__file__).resolve().parent.parent
ORIGINALS = PROJECT.parent
ASSETS = PROJECT / "public" / "productos"
THEME_NAMES = {
    "dia-muertos": "Día de Muertos",
    "primera-comunion": "Primera comunión",
}


def theme_from_folder(folder):
    folded = unicodedata.normalize("NFKD", folder.lower()).encode("ascii", "ignore").decode()
    key = re.sub(r"[^a-z0-9]+", "-", folded).strip("-")
    return {"id": key, "name": THEME_NAMES.get(key, folder.replace("_", " ").capitalize())}


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    catalog_path = PROJECT / "catalogo.json"
    previous = {
        item["id"]: item
        for item in json.loads(catalog_path.read_text(encoding="utf-8"))
    } if catalog_path.exists() else {}
    products = {}
    categories = [
        ("servilletas", "Servilleta", 14500),
        ("manteles", "Mantel", 69000),
        ("carpetas", "Carpeta decorativa", 22500),
    ]
    for folder, label, price in categories:
        prefix = ORIGINALS / folder
        category_number = max((
            int(item["name"][len(label):].strip())
            for item in previous.values()
            if item["category"] == folder and item["name"].startswith(label + " ")
            and item["name"][len(label):].strip().isdigit()
        ), default=0)
        for source in sorted(prefix.rglob("*")):
            if not source.is_file() or source.suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp"}:
                continue
            digest = hashlib.sha256(source.read_bytes()).hexdigest()[:16]
            slug = f"{folder}-{digest}"
            themes = [theme_from_folder(part) for part in source.relative_to(prefix).parts[:-1]]
            if slug in products:
                known = {item["id"] for item in products[slug]["themes"]}
                products[slug]["themes"].extend(item for item in themes if item["id"] not in known)
                continue
            saved = previous.get(slug, {})
            if not saved:
                category_number += 1
            full = ASSETS / f"{slug}.webp"
            small = ASSETS / f"{slug}-mini.webp"
            if not full.exists() or not small.exists():
                with Image.open(source) as original:
                    photo = ImageOps.exif_transpose(original).convert("RGB")
                    photo.thumbnail((1400, 1400))
                    photo.save(full, quality=83, method=4)
                    thumb = ImageOps.contain(photo, (500, 500))
                    thumb.save(small, quality=79, method=4)
            products[slug] = {
                "id": slug,
                "name": saved.get("name", f"{label} {category_number:02d}"),
                "category": folder,
                "themes": themes,
                "price": saved.get("price", price),
                "image": f"/productos/{slug}.webp",
                "thumbnail": f"/productos/{slug}-mini.webp",
            }
    catalog_path.write_text(
        json.dumps(list(products.values()), ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"{len(products)} fotografías integradas")


if __name__ == "__main__":
    main()
