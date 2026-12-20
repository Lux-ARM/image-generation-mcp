# Exemple : client MCP générique

Tout client compatible MCP peut lancer Image Generation MCP en STDIO. Exemple de bloc de configuration (adaptez la commande et les chemins) :

```json
{
  "mcpServers": {
    "image-generation": {
      "command": "node",
      "args": ["C:/path/to/image-generation-mcp/src/server.mjs"],
      "env": {
        "COMFYUI_HOST": "127.0.0.1",
        "COMFYUI_PORT": "8188",
        "AI_MODELS_ROOT": "C:/path/to/models",
        "AI_MODEL_CATALOG_PATH": "C:/path/to/models.json",
        "AI_WORKFLOWS_ROOT": "C:/path/to/workflows",
        "AI_OUTPUT_ROOT": "C:/path/to/outputs",
        "AI_TEMP_ROOT": "C:/path/to/state"
      }
    }
  }
}
```

Aucune dépendance au client : le serveur ne lit rien de spécifique au harness. Le catalogue de modèles reste interne au MCP (`AI_MODEL_CATALOG_PATH`) ; le client n'a pas besoin de le connaître.

Vérification : demandez à l'agent d'appeler `list_models` ou `get_backend_status`.
