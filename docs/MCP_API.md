# API MCP de l'Image Generation MCP

Transport : **STDIO** (JSON-RPC 2.0, un message JSON par ligne). Outils uniquement.
17 outils sont exposés via `tools/list` et appelés par `tools/call`.

## Découverte et information des modèles

| Outil | Paramètres principaux | Résultat |
|---|---|---|
| `list_models` | filtres éventuels | modèles AI-Lab + registre local + inventaire ComfyUI avec capacités et statut |
| `get_model_info` | `model_id` (alias `get_model_details`) | fiche complète : identité, disponibilité, mémoire, scores AI-Lab, workflows |
| `get_model_capabilities` | `model_id` | tâches réellement supportées et paramètres utilisables |
| `get_model_intelligence` | `model_id` | score AI-Lab consolidé (8 catégories), rang, confiance, temps et mémoire |
| `recommend_model` | catégorie, tâche, qualité, contraintes VRAM/RAM | modèles recommandés |

## Génération

| Outil | Paramètres | Résultat |
|---|---|---|
| `generate_image` | `model_id`, `prompt`, `negative_prompt`?, `number_of_images` (1-8), `seed`, `seed_strategy` (fixed/vary), `width`, `height`, `steps`, `cfg`, autres paramètres de workflow | `job_id` immédiat |

Les paramètres acceptés dépendent du workflow du modèle ; un paramètre non supporté est **refusé**, jamais ignoré.

## Suivi des jobs

| Outil | Paramètres | Résultat |
|---|---|---|
| `get_job_status` | `job_id` | état, progression, modèle, paramètres, erreurs |
| `list_jobs` | filtre d'état | générations récentes |
| `cancel_job` | `job_id` | annulation en file ou interruption en cours |
| `get_job_result` | `job_id` | chemins des images, seeds, métadonnées |
| `get_generated_image` | `job_id` + index, ou chemin sous `AI_OUTPUT_ROOT` | contenu de l'image |

## Backend ComfyUI

| Outil | Résultat |
|---|---|
| `get_backend_status` | joignable, URL, version, file, mémoire, configuration |
| `start_backend` | démarre ComfyUI **seulement** si `COMFYUI_AUTOSTART=true` et exécutable configuré |
| `stop_backend` | arrête uniquement l'instance lancée par ce MCP |
| `load_model` | pas d'API fiable de préchargement : état honnête retourné |
| `unload_model` | `POST /free` et VRAM mesurée avant/après |

## Divers

| Outil | Résultat |
|---|---|
| `enhance_prompt` | amélioration par gabarit local, sans LLM ni service externe ; l'original est conservé |

## Erreurs

Les erreurs sont retournées en contenu `isError` avec un message explicite (paramètre invalide, ComfyUI injoignable, workflow absent, modèle indisponible…).
