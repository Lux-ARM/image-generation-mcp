# Modèles de l'Image Generation MCP

Ce document liste les modèles référencés par le catalogue Image Generation MCP. **Aucun poids n'est distribué par ce dépôt.**

> **Avertissement licences** : les licences des poids sont **UNKNOWN** tant qu'elles n'ont pas été lues sur la carte officielle de chaque dépôt. Elles ne peuvent jamais être déduites de la licence du code (ComfyUI est GPL-3.0, cela ne dit rien de la licence des poids). Vérifiez chaque licence avant tout usage, en particulier commercial.

| Modèle | Architecture | Dépôt source officiel | Fichiers principaux | SHA-256 (préfixe) | Licence | Restriction |
|---|---|---|---|---|---|---|
| Qwen-Image 2.1 | qwen_image | https://huggingface.co/Comfy-Org/Qwen-Image-2.1 | diffusion_model INT8, text_encoder Qwen3-VL W4A8, VAE BF16 | `cb74113cb03faecd…` | **UNKNOWN** | à vérifier |
| FLUX.2 Klein 4B | flux2_gguf | https://huggingface.co/unsloth/FLUX.2-klein-4B-GGUF | DiT Q4_K_M, Qwen3-4B Q4, VAE FLUX2 | `0b25d143c8469b34…` | **UNKNOWN** | à vérifier |
| Z-Image Turbo | zimage_gguf | https://huggingface.co/jayn7/Z-Image-Turbo-GGUF | DiT Q4_K_M, Qwen3-4B Q4, VAE ae | `745ec270db042409…` | **UNKNOWN** | à vérifier |
| Anima 2B Turbo | anima_native | *source non documentée* | DiT, Qwen3-0.6B, VAE Qwen | **UNKNOWN** | **UNKNOWN** | provenance à documenter |
| RealVisXL V5 | sdxl_checkpoint | https://huggingface.co/SG161222/RealVisXL_V5.0 | checkpoint fp16 | `6a35a7855770ae98…` | **UNKNOWN** | à vérifier |
| WAI Illustrious v17 | sdxl_checkpoint | https://huggingface.co/LyliaEngine/waiIllustriousSDXL_v170 | checkpoint | `f116b0c78ff44146…` | **UNKNOWN** | à vérifier |
| Juggernaut XL v9 | sdxl_checkpoint | https://huggingface.co/RunDiffusion/Juggernaut-XL-v9 | checkpoint | `c9e3e68f89b8e386…` | **UNKNOWN** | à vérifier |
| SDXL 1.0 | sdxl_checkpoint | https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0 | checkpoint | `31e35c80fc4829d1…` | **UNKNOWN** | à vérifier |
| DreamShaper 8 | sd15_checkpoint | https://huggingface.co/Lykon/DreamShaper | checkpoint | `879db523c30d3b90…` | **UNKNOWN** | à vérifier |
| Realistic Vision V6 | sd15_checkpoint | https://huggingface.co/SG161222/Realistic_Vision_V6.0_B1_noVAE | checkpoint fp16 | `c48bfd159cd7a650…` | **UNKNOWN** | à vérifier |

## Conditions d'accès

Aucun des dix modèles n'est déclaré « gated » dans le catalogue actuel ; ce point doit être revérifié sur chaque dépôt (certains modèles Hugging Face exigent l'acceptation d'une licence). Aucun token n'est stocké dans ce dépôt : si une source exige une authentification, utilisez `HF_TOKEN` dans votre environnement.

## Installation

1. Consultez la page officielle du modèle et lisez sa licence.
2. Téléchargez les fichiers (le futur `scripts/download_models.py`, explicitement, ou manuellement).
3. Placez-les dans la racine `AI_MODELS_ROOT` selon `storage_layout` du catalogue.
4. Vérifiez `python scripts/validate_models.mjs` (avec ComfyUI démarré).

Les hashes complets figurent dans les manifestes locaux `<poids>.manifest.json` lorsqu'ils existent.
