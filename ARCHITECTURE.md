# Architecture de l'Image Generation MCP

Image Generation MCP est une passerelle **MCP locale** (STDIO, JSON-RPC) qui expose ComfyUI comme moteur de génération d'images à n'importe quel agent compatible MCP. Elle ne dépend d'aucun client particulier.

```
Agent MCP (OpenCode, client générique…)
   │  STDIO : JSON-RPC 2.0, un message par ligne
   ▼
Image Generation MCP (src/server.mjs)
   ├── tools.mjs        17 outils MCP
   ├── adapters.mjs     graphes API ComfyUI par famille de modèles
   ├── workflows.mjs    chargement et validation des workflows
   ├── comfy.mjs        client HTTP / WebSocket de ComfyUI
   ├── jobs.mjs         file de jobs, une génération GPU à la fois
   ├── engine.mjs       démarrage/arrêt contrôlé du backend
   ├── generation.mjs   exécution d'une génération
   ├── catalog.mjs      catalogue déclaratif (models.json)
   ├── registry.mjs     registre local (workflows/capacités)
   ├── recommend.mjs    recommandation (AI-Lab, VRAM/RAM)
   ├── prompt.mjs       amélioration de prompt locale (gabarits)
   ├── paths.mjs        résolution des racines de stockage
   ├── config.mjs       .env + variables d'environnement
   └── server.mjs       boucle JSON-RPC
   │  HTTP (prompt/queue/history) + WebSocket /ws
   ▼
ComfyUI (installation externe configurable) ──► GPU
```

## Transport MCP

- **STDIO uniquement** : le serveur lit du JSON-RPC sur stdin et répond sur stdout ; les logs vont sur stderr.
- Versions MCP acceptées : 2024-11-05, 2025-03-26, 2025-06-18 (outils seulement).
- Aucune dépendance au client : n'importe quel harness MCP peut le lancer.

## Communication avec ComfyUI

- HTTP vers `COMFYUI_BASE_URL` ou `http://COMFYUI_HOST:COMFYUI_PORT` : soumission (`/prompt`), file (`/queue`), historique (`/history`), interruption (`/interrupt`), libération mémoire (`/free`), fichiers (`/view`), informations (`/object_info`, `/system_stats`).
- WebSocket `/ws` pour la progression lorsque disponible.
- Le MCP peut démarrer/arrêter ComfyUI **seulement** si `COMFYUI_AUTOSTART=true` et qu'un exécutable est configuré ; il n'arrête jamais une instance externe.

## Adaptateurs de modèles

Chaque famille (SD1.5, SDXL, Qwen-Image, FLUX.2 GGUF, Z-Image GGUF, Anima) a un adaptateur qui construit le graphe API ComfyUI et traduit les paramètres génériques (`width`, `height`, `steps`, `cfg`, `seed`, `sampler`…). L'agent ne voit jamais un graphe.

## Gestion des jobs

- File d'attente sérialisée : **une seule génération GPU à la fois** (`AI_MAX_CONCURRENT_JOBS=1` par défaut).
- Chaque job : id, modèle, paramètres, état, progression, erreurs, résultats.
- Annulation : retrait de la file ou interruption réelle via ComfyUI.
- Les historiques sont persistés sous `AI_TEMP_ROOT` / `AI_OUTPUT_ROOT`.

## Gestion des sorties

Toutes les images et métadonnées restent sous `AI_OUTPUT_ROOT`, jamais dans le code. `get_job_result` et `get_generated_image` les exposent.

## Limites de concurrence

Une génération GPU à la fois ; les autres requêtes attendent. Le backend ComfyUI gère sa propre file, Image Generation MCP la bride.

## Sécurité

- Aucun shell ni exécution de commande exposée.
- Aucun chemin codé en dur : racines fournies par l'environnement.
- `get_generated_image` accepte un chemin uniquement sous `AI_OUTPUT_ROOT`.
- Aucun téléchargement de modèle par le MCP.
