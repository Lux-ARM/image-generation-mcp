# Intégration du MCP Gateway dans différents clients

Le serveur est un MCP standard sur **STDIO** : tout client qui sait lancer un
processus local et parler JSON-RPC peut l'utiliser, sans modification du serveur.

## OpenCode

Dans `opencode.json` (projet) ou `~/.config/opencode/opencode.jsonc` :

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "image-generation": {
        "type": "local",
        "command": ["node", "C:/chemin/vers/image-generation-mcp/src/server.mjs"],
        "environment": {
          "COMFYUI_PORT": "8191",
          "AI_MODELS_ROOT": "C:/chemin/vers/AI_LAB/03_SHARED_TOOLS/models",
          "AI_MODELS_EXTRA_PATHS": "C:/chemin/vers/AI_LAB/03_SHARED_TOOLS/POC/ideogram46",
          "AI_MODEL_CATALOG_PATH": "C:/chemin/vers/image-generation-mcp/models.json",
          "AI_LAB_DATA_PATH": "C:/chemin/vers/AI_LAB/04_MASTER_REPORT",
          "AI_WORKFLOWS_ROOT": "C:/chemin/vers/image-generation-mcp/workflows",
          "AI_OUTPUT_ROOT": "C:/chemin/vers/sorties",
          "AI_TEMP_ROOT": "C:/chemin/vers/etat"
        },
        "disabled": false
      }
    }
  }
}
```

Redémarrer OpenCode : les outils sont exposés sous `image-generation_<outil>`. Un serveur
`"disabled": true` peut être activé depuis `/mcps`.

## Claude Desktop

`claude_desktop_config.json` :

```json
{
  "mcpServers": {
    "image-generation": {
      "command": "node",
      "args": ["C:/chemin/vers/image-generation-mcp/src/server.mjs"],
      "env": {
        "AI_LAB_DATA_PATH": "C:/chemin/vers/AI_LAB/04_MASTER_REPORT",
        "AI_WORKFLOWS_ROOT": "C:/chemin/vers/image-generation-mcp/workflows",
        "AI_OUTPUT_ROOT": "C:/chemin/vers/sorties",
        "AI_TEMP_ROOT": "C:/chemin/vers/etat"
      }
    }
  }
}
```

## Tout autre client MCP (STDIO)

- Commande : `node <chemin>/image-generation-mcp/src/server.mjs`
- Transport : STDIO, un message JSON par ligne.
- Environment : au minimum `AI_LAB_DATA_PATH`, `AI_WORKFLOWS_ROOT`, `AI_OUTPUT_ROOT`,
  `AI_TEMP_ROOT`, et `COMFYUI_PORT`/`COMFYUI_BASE_URL` si ComfyUI n'est pas sur 8188.
- Capacité utilisée : `tools` (`initialize` → `tools/list` → `tools/call`).

## HTTP Streamable

Le transport STDIO couvre l'usage local (agents sur la même machine). Une variante
HTTP Streamable n'est pas fournie dans cette version : elle n'apporte rien pour
OpenCode/Claude Desktop et ajoute une surface réseau à sécuriser. Le serveur étant
sans dépendance, elle pourra être ajoutée derrière la même couche d'outils si un
client distant en a besoin.
