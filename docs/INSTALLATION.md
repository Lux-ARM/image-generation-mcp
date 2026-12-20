# Installation

## Prérequis

| Élément | Obligatoire | Version testée |
|---|---|---|
| Node.js | oui (≥ 20) | v22.24.0, v26.13.0 |
| ComfyUI | oui pour générer (+ modèles) | 0.48.0 (Python 3.13.14, PyTorch 2.14.1+cu130) |
| GPU | recommandé | RTX 4050 Laptop 6 Go validée |
| Python | seulement pour l'installateur | 3.x |

## Étapes

1. Copier ou cloner le dépôt.
2. `Copy-Item .env.example .env` puis renseigner au minimum `COMFYUI_PORT`, `AI_MODELS_ROOT`, `AI_MODEL_CATALOG_PATH`, `AI_WORKFLOWS_ROOT`, `AI_OUTPUT_ROOT`, `AI_TEMP_ROOT`.
3. Configurer ComfyUI pour qu'il voie les modèles (`extra_model_paths.yaml` ou dossier `models`).
4. Lancer le serveur : `node src/server.mjs`.
5. Connecter un client MCP (voir `examples/`).

## Installateur (modèles)

`python installer/install.py` aide à installer les fichiers de modèles dans la racine configurée. Aucun modèle n'est téléchargé automatiquement.

## Sans modèle

Le serveur démarre même sans modèle ; les outils de diagnostic répondent et les générations retournent une erreur explicite.
