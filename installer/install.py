"""Image Generation MCP model installer - standalone (ComfyUI and MCP not required).

Usage:
    python install.py list [--installed]
    python install.py show qwen-image-2.1
    python install.py install qwen-image-2.1 [flux2-klein-4b ...]
    python install.py verify [qwen-image-2.1 ...]
    python install.py status

Storage root: MODEL_STORAGE_PATH (default: ../MODEL_STORAGE next to this file).
Catalogue: MODEL_CATALOG_PATH (default: ../models.json).
Hugging Face token (gated repos only): HF_TOKEN environment variable, never logged.
"""
import argparse
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
CATALOG = Path(os.environ.get("MODEL_CATALOG_PATH") or HERE.parent / "models.json")
STORAGE = Path(os.environ.get("MODEL_STORAGE_PATH") or HERE.parent / "MODEL_STORAGE")
STORAGE_ROOTS = [STORAGE] + [
    Path(item) for item in os.environ.get("MODEL_STORAGE_EXTRA_PATHS", "").split(";") if item.strip()
]
BLOCK = 1024 * 1024


def log(message):
    print(message, flush=True)


def load_catalog():
    if not CATALOG.is_file():
        sys.exit(f"Catalogue introuvable : {CATALOG}")
    return json.loads(CATALOG.read_text(encoding="utf-8-sig"))


def component_path(component):
    relative = component["file"].split("/")
    for root in STORAGE_ROOTS:
        candidate = root.joinpath(*relative)
        if candidate.exists():
            return candidate
        # Repli : fichier à plat à la racine (staging historique).
        flat = root / relative[-1]
        if flat.exists():
            return flat
    return STORAGE.joinpath(*relative)


def hf_url(source):
    owner_repo, *rest = source.split("/")
    repo = f"{owner_repo}/{rest[0]}"
    return f"https://huggingface.co/{repo}/resolve/main/{'/'.join(rest[1:])}"


def hf_lfs_sha(source):
    """Published LFS sha256 from the HF API (public repos only), or None."""
    owner_repo, *rest = source.split("/")
    repo = f"{owner_repo}/{rest[0]}"
    path = "/".join(rest[1:])
    try:
        with urllib.request.urlopen(f"https://huggingface.co/api/models/{repo}/tree/main/{path}", timeout=30) as response:
            item = json.load(response)
        if isinstance(item, list):
            item = next((x for x in item if x.get("path") == path), {})
        return (item.get("lfs") or {}).get("oid")
    except Exception:
        return None


def sha256_of(path):
    import hashlib
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(8 * BLOCK), b""):
            digest.update(block)
    return digest.hexdigest()


def download(url, dest, token="", expected_sha=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    have = dest.stat().st_size if dest.exists() else 0
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, headers={**headers, **({"Range": f"bytes={have}-"} if have else {})})
    try:
        response = urllib.request.urlopen(request, timeout=60)
    except urllib.error.HTTPError as error:
        if error.code in (401, 403):
            return {"error": "accès refusé : licence non acceptée ou jeton Hugging Face manquant (HF_TOKEN)."}
        raise
    total = have + int(response.headers.get("Content-Length") or 0)
    started, last = time.time(), time.time()
    with open(dest, "ab") as handle:
        while True:
            block = response.read(BLOCK)
            if not block:
                break
            handle.write(block)
            have += len(block)
            if time.time() - last >= 5:
                speed = have / max(time.time() - started, 1) / (1024 * 1024)
                log(f"    {have / 1024 / 1024:.0f} / {total / 1024 / 1024:.0f} Mo ({speed:.2f} Mo/s)")
                last = time.time()
    if expected_sha and sha256_of(dest) != expected_sha:
        dest.unlink(missing_ok=True)
        return {"error": "SHA-256 incorrect, fichier supprimé (relancer le téléchargement)."}
    return {"ok": True, "bytes": have}


def model_by_id(catalog, model_id):
    for model in catalog["models"]:
        if model["id"] == model_id:
            return model
    sys.exit(f"Modèle inconnu : {model_id} (voir 'list')")


def shared_components(catalog):
    counts = {}
    for model in catalog["models"]:
        for component in model.get("components", {}).values():
            counts[component["file"]] = counts.get(component["file"], 0) + 1
    return {path for path, count in counts.items() if count > 1}


def cmd_list(catalog, args):
    shared = shared_components(catalog)
    for model in catalog["models"]:
        present = all(component_path(c).exists() for c in model["components"].values())
        if args.installed and not present:
            continue
        tag = "installé" if present else "absent "
        shares = " · composants partagés" if any(c["file"] in shared for c in model["components"].values()) else ""
        log(f"  [{tag}] {model['id']:<22} {model['name']}{shares}")


def cmd_show(catalog, args):
    model = model_by_id(catalog, args.model_id)
    shared = shared_components(catalog)
    log(f"{model['name']} ({model['id']}) · {model['family']} · adaptateur {model.get('adapter')} · profil AI-Lab {model.get('ai_lab_profile')}")
    for role, component in model["components"].items():
        path = component_path(component)
        mark = "présent" if path.exists() else "MANQUANT"
        share = " (partagé)" if component["file"] in shared else ""
        log(f"  {role:<14} {mark:<9}{share} {component['file']}")
        log(f"                 source : {component.get('source') or 'non documentée'}")


def cmd_install(catalog, args):
    token = os.environ.get("HF_TOKEN", "")
    shared = shared_components(catalog)
    done, skipped = [], []
    for model_id in args.model_ids:
        model = model_by_id(catalog, model_id)
        log(f"== {model['name']} ==")
        for role, component in model["components"].items():
            path = component_path(component)
            if path.exists():
                skipped.append(component["file"])
                log(f"  {role}: déjà présent ({path.name})")
                continue
            if not component.get("source"):
                log(f"  {role}: source non documentée, téléchargement impossible - fichier à placer dans {path}")
                continue
            url = hf_url(component["source"])
            log(f"  {role}: {url}")
            result = download(url, path, token, hf_lfs_sha(component["source"]) if not token else None)
            if result.get("error"):
                log(f"    ÉCHEC : {result['error']}")
            else:
                done.append(component["file"])
        missing = [c["file"] for c in model["components"].values() if not component_path(c).exists()]
        log(f"  état : {'COMPLET' if not missing else 'INCOMPLET - manque ' + ', '.join(missing)}")
    log(f"\nTéléchargés : {len(done)} · déjà présents : {len(skipped)} · partagés non dupliqués : {sorted(set(skipped) & shared)}")


def cmd_verify(catalog, args):
    ids = args.model_ids or [m["id"] for m in catalog["models"]]
    bad = 0
    for model_id in ids:
        model = model_by_id(catalog, model_id)
        for role, component in model["components"].items():
            path = component_path(component)
            if not path.exists():
                log(f"  MANQUANT {model_id}/{role}: {component['file']}")
                bad += 1
                continue
            sha = component.get("sha256")
            if sha:
                ok = sha256_of(path) == sha
                log(f"  {'OK' if ok else 'SHA INCORRECT'} {model_id}/{role}")
                bad += 0 if ok else 1
            else:
                log(f"  présent {model_id}/{role} ({path.stat().st_size / 1024 / 1024:.1f} Mo, sha non déclaré)")
    log(f"\n{bad} problème(s).")


def cmd_status(catalog, args):
    shared = shared_components(catalog)
    for model in catalog["models"]:
        present = [role for role, c in model["components"].items() if component_path(c).exists()]
        state = "INSTALLED" if len(present) == len(model["components"]) else ("PARTIEL" if present else "ABSENT")
        log(f"  {state:<9} {model['id']:<22} {len(present)}/{len(model['components'])} composants")
    log(f"\nRacine de stockage : {STORAGE}")
    log(f"Composants partagés (jamais supprimés automatiquement) : {len(shared)}")


def main():
    parser = argparse.ArgumentParser(description="Installateur de modèles Image Generation MCP")
    sub = parser.add_subparsers(dest="command", required=True)
    p_list = sub.add_parser("list")
    p_list.add_argument("--installed", action="store_true")
    p_show = sub.add_parser("show")
    p_show.add_argument("model_id")
    p_install = sub.add_parser("install")
    p_install.add_argument("model_ids", nargs="+")
    p_verify = sub.add_parser("verify")
    p_verify.add_argument("model_ids", nargs="*")
    sub.add_parser("status")
    args = parser.parse_args()
    catalog = load_catalog()
    {"list": cmd_list, "show": cmd_show, "install": cmd_install, "verify": cmd_verify, "status": cmd_status}[args.command](catalog, args)


if __name__ == "__main__":
    main()
