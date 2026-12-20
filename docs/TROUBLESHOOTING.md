# Dépannage

| Symptôme | Cause probable | Solution |
|---|---|---|
| `ComfyUI est injoignable` | backend arrêté ou mauvais port | démarrer ComfyUI, vérifier `COMFYUI_HOST/PORT` (`get_backend_status`) |
| Modèle « indisponible » dans `list_models` | poids absents ou mal placés sous `AI_MODELS_ROOT` | vérifier le fichier et `storage_layout` du catalogue |
| `Workflow absent` | `AI_WORKFLOWS_ROOT` incorrect | pointer le dossier des couples `*.workflow.json` + `*.manifest.json` |
| Paramètre refusé par `generate_image` | non supporté par le workflow du modèle | consulter `get_model_capabilities` |
| VRAM insuffisante | modèle trop gros ou images multiples | réduire résolution/nombre d'images, une génération à la fois |
| Images introuvables | `AI_OUTPUT_ROOT` changé | vérifier la racine des sorties |
| Espace disque | images et états accumulés | archiver `AI_OUTPUT_ROOT` |
| Le serveur ne démarre pas | Node < 20 | mettre à jour Node.js |

Diagnostic rapide : `get_backend_status`, `list_models`, puis `get_job_status` du dernier job.
