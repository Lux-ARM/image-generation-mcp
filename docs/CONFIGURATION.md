# Configuration

La configuration provient de `.env` (ou `AI_MCP_ENV_FILE`) puis des variables d'environnement réelles, qui ont toujours la priorité. Aucune valeur de chemin n'est codée en dur dans le code.

| Variable | Défaut | Rôle |
|---|---|---|
| `COMFYUI_HOST` | `127.0.0.1` | hôte de ComfyUI |
| `COMFYUI_PORT` | `8188` | port de ComfyUI (8191 dans l'exemple AI-Lab) |
| `COMFYUI_BASE_URL` | vide | prioritaire sur HOST/PORT si renseigné |
| `COMFYUI_AUTOSTART` | `false` | autorise `start_backend` |
| `COMFYUI_EXECUTABLE_PATH` | vide | exécutable ComfyUI pour le démarrage géré |
| `COMFYUI_INSTALL_PATH` | vide | installation ComfyUI |
| `AI_MODELS_ROOT` | vide | racine des poids |
| `AI_MODELS_EXTRA_PATHS` | vide | racines supplémentaires (`;`) |
| `AI_MODEL_CATALOG_PATH` | vide | catalogue `models.json` |
| `AI_MODELS_REGISTRY_PATH` | vide | registre local optionnel |
| `AI_LAB_DATA_PATH` | vide | données AI-Lab (exemple historique seulement) |
| `AI_OUTPUT_ROOT` | vide | images + métadonnées |
| `AI_TEMP_ROOT` | vide | états temporaires |
| `AI_WORKFLOWS_ROOT` | vide | couples `<workflow>.{workflow,manifest}.json` |
| `AI_MAX_CONCURRENT_JOBS` | `1` | générations GPU simultanées |
| `AI_DEFAULT_TIMEOUT` | `600000` | timeout d'un job (ms) |
| `AI_JOB_POLL_INTERVAL` | `2000` | intervalle de suivi (ms) |
| `AI_MAX_IMAGES_PER_REQUEST` | voir `.env.example` | images max par requête |
| `AI_MCP_ENV_FILE` | `.env` | fichier de configuration alternatif |
| `AI_LOG_LEVEL` | `info` | niveau de log |

## Indépendance du client MCP

Le catalogue de modèles est interne au MCP (`AI_MODEL_CATALOG_PATH`). Un client MCP n'a pas besoin de le connaître : il appelle `list_models`. Ne dupliquez pas ces valeurs dans la configuration du client, sauf si vous souhaitez qu'il lance le serveur avec des variables spécifiques.

## Exemple portable

Voir `examples/generic-mcp-client/` et `examples/ai-lab/`.
