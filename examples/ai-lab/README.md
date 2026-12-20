# Exemple : environnement AI-Lab (historique)

Cette configuration reproduit l'usage historique de l'Image Generation MCP dans le laboratoire AI-Lab.
Elle est fournie **comme exemple** : Image Generation MCP n'en dépend pas et fonctionne avec n'importe
quelle autre organisation de dossiers.

```jsonc
// opencode.jsonc - bloc mcp.servers.image-generation (exemple, chemins à adapter)
"image-generation": {
  "type": "local",
  "command": ["node", "C:/path/to/image-generation-mcp/src/server.mjs"],
  "environment": {
    "COMFYUI_HOST": "127.0.0.1",
    "COMFYUI_PORT": "8188",
    "AI_LAB_DATA_PATH": "C:/path/to/AI_LAB/04_MASTER_REPORT",
    "AI_MODELS_ROOT": "C:/path/to/AI_LAB/03_SHARED_TOOLS/models",
    "AI_WORKFLOWS_ROOT": "C:/path/to/image-generation-mcp/workflows",
    "AI_OUTPUT_ROOT": "C:/path/to/outputs",
    "AI_TEMP_ROOT": "C:/path/to/state",
    "AI_MAX_CONCURRENT_JOBS": "1"
  }
}
```

Notes :
- `AI_LAB_DATA_PATH` est **facultatif** : sans lui (ou sans données AI-Lab), les outils d'intelligence de modèles retournent simplement moins d'informations.
- Les chemins AI-Lab ne sont jamais requis par le code.
