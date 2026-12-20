# Image Generation MCP

Passerelle **MCP locale** (STDIO, JSON-RPC) qui rend ComfyUI utilisable par n'importe quel agent compatible MCP : découverte de modèles, génération d'images, suivi de jobs et gestion du backend. Zéro dépendance npm, Node.js ≥ 20.

## Le problème résolu

ComfyUI est un moteur puissant mais son API (graphes de nodes, file, WebSocket) n'est pas directement exploitable par un agent. Image Generation MCP traduit des appels simples (`generate_image` avec un `model_id` et un prompt) en graphes ComfyUI, gère la file, les jobs, les sorties et les erreurs - sans que l'agent voie jamais un workflow.

## Architecture

`src/server.mjs` (MCP STDIO) → modules internes (outils, adaptateurs, workflows, jobs, catalogue, recommandation) → **HTTP/WebSocket** vers une installation ComfyUI externe configurable → GPU. Détail : [ARCHITECTURE.md](ARCHITECTURE.md).

## Fonctionnalités

- 17 outils MCP : découverte et fiches de modèles, capacités, intelligence AI-Lab, recommandation, génération, suivi/annulation de jobs, résultats et images, état/démarrage/arrêt du backend, déchargement VRAM, amélioration de prompt.
- Une seule génération GPU à la fois ; file d'attente sérialisée.
- Aucun chemin codé en dur, aucun shell exposé.
- Démarre sans modèle ; erreurs explicites si un modèle manque.

## Les 17 outils MCP

`list_models`, `get_model_info` (alias `get_model_details`), `get_model_capabilities`, `get_model_intelligence`, `recommend_model`, `generate_image`, `get_job_status`, `list_jobs`, `cancel_job`, `get_job_result`, `get_generated_image`, `get_backend_status`, `start_backend`, `stop_backend`, `load_model`, `unload_model`, `enhance_prompt`.

Détail des paramètres : [docs/MCP_API.md](docs/MCP_API.md).

## Moteurs pris en charge

- **ComfyUI** (unique moteur d'inférence), installation externe : portable, desktop ou autonome, sur n'importe quel emplacement.
- Familles de modèles : SD1.5, SDXL, Qwen-Image, FLUX.2 (GGUF), Z-Image (GGUF), Anima.

## Prérequis

Node.js ≥ 20 · ComfyUI avec ses modèles · GPU recommandé (RTX 4050 6 Go validée) · Python seulement pour l'installateur.

## Installation

```powershell
Copy-Item .env.example .env
# renseigner COMFYUI_PORT, AI_MODELS_ROOT, AI_MODEL_CATALOG_PATH,
# AI_WORKFLOWS_ROOT, AI_OUTPUT_ROOT, AI_TEMP_ROOT
node src/server.mjs
```

Guide complet : [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Configuration

Toutes les valeurs viennent de `.env` ou de variables d'environnement (voir [docs/CONFIGURATION.md](docs/CONFIGURATION.md) et `examples/`).

## Connexion à un client MCP

Tout client compatible MCP peut lancer le serveur en STDIO. Exemples : [examples/generic-mcp-client](examples/generic-mcp-client/) et [examples/ai-lab](examples/ai-lab/).

## Modèles

Aucun poids n'est distribué par ce dépôt. Provenance, empreintes et licences (souvent UNKNOWN à ce stade) : [MODELS.md](MODELS.md) et [docs/MODEL_CATALOG.md](docs/MODEL_CATALOG.md).

## Limites actuelles

- Génération text-to-image principalement : pas d'img2img, inpainting, masques, RGBA ni multi-références.
- Un seul workflow stocké (SDXL) ; les autres familles passent par des graphes générés par les adaptateurs.
- `load_model` partiel (pas d'API fiable côté ComfyUI).
- Les tests e2e exigent ComfyUI démarré.

## Licences des composants externes

- ComfyUI : GPL-3.0 (installation externe, non distribuée ici).
- ComfyUI-GGUF : Apache-2.0 (requis pour les modèles GGUF).
- Modèles : licences UNKNOWN à vérifier modèle par modèle (voir MODELS.md).

La licence du code l'Image Generation MCP est en cours de décision (Apache-2.0 envisagée ; fichier LICENSE non créé à ce stade).
