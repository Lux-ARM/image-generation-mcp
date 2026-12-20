# Catalogue des modèles

Deux niveaux existent :

1. **Catalogue déclaratif** (`models.json`, chemin `AI_MODEL_CATALOG_PATH`) : liste logique des modèles exposés par Image Generation MCP, avec architecture, composants (fichier relatif aux racines + source HF), paramètres par défaut et capacités.
2. **Inventaire local des poids** (`AI_MODELS_ROOT` + `AI_MODELS_EXTRA_PATHS`) : fichiers réellement présents sur le disque, lus par le MCP pour vérifier la disponibilité.

## Structure d'une entrée

```json
{
  "id": "sdxl-1.0",
  "name": "SDXL 1.0 base",
  "architecture": "sdxl_checkpoint",
  "family": "SDXL",
  "adapter": "sdxl",
  "capabilities": ["text-to-image"],
  "components": { "checkpoint": { "file": "checkpoints/sd_xl_base_1.0.safetensors", "source": "stabilityai/stable-diffusion-xl-base-1.0" } },
  "defaults": { "width": 1024, "height": 1024, "steps": 25, "cfg": 7, "sampler": "dpmpp_2m", "scheduler": "karras" }
}
```

## Règles

- `source: null` signifie **provenance non documentée** - ne pas l'inventer.
- Un fichier présent ne prouve pas qu'un modèle est fonctionnel : l'état est vérifié par `list_models`/`get_model_info`.
- Les chemins de composants sont **relatifs** aux racines de stockage.
- Les licences des poids sont UNKNOWN tant qu'elles n'ont pas été lues sur leur dépôt (voir `MODELS.md`).

## Exemples fournis

- `models/models.example.json` - catalogue public exemple (sans chemins machine).
- `models/models.manifest.example.json` - manifeste de téléchargement (futur `download_models.py`).
