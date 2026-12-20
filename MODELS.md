# Modèles de Image Generation MCP

Ce document liste les modèles référencés par le catalogue de Image Generation MCP. **Aucun poids n'est distribué par ce dépôt.**

> **Avertissement licences** : les licences ci-dessous proviennent des cartes officielles Hugging Face et, lorsque indiqué, des textes de licence consultés le 2026-12-20. Elles ne peuvent jamais être déduites de la licence du code (ComfyUI est GPL-3.0, ce qui ne dit rien des poids). Vérifiez chaque licence avant tout usage, en particulier commercial.

Niveaux de preuve : **LICENSE_VERIFIED** = texte intégral consulté · **DECLARED_ONLY** = métadonnée officielle sans texte intégral · **CONFLICTING_EVIDENCE** = sources contradictoires · **UNKNOWN** = non établi.

| Modèle | Architecture | Dépôt source officiel | Fichiers principaux | SHA-256 (préfixe) | Licence (poids) | Commercial | Preuve |
|---|---|---|---|---|---|---|---|
| Qwen-Image 2.1 | qwen_image | https://huggingface.co/Qwen/Qwen-Image-2.1 (repack : Comfy-Org/Qwen-Image-2.1) | diffusion_model INT8, text_encoder Qwen3-VL W4A8, VAE BF16 | `cb74113cb03faecd…` | **Qwen Research License** | **NON** sans licence séparée de Qwen | **LICENSE_VERIFIED** |
| FLUX.2 Klein 4B | flux2_gguf | https://huggingface.co/black-forest-labs/FLUX.2-klein-4B (GGUF : unsloth) | DiT Q4_K_M, Qwen3-4B Q4, VAE FLUX2 | `0b25d143c8469b34…` | **Apache-2.0** | OUI | DECLARED_ONLY |
| Z-Image Turbo | zimage_gguf | https://huggingface.co/Tongyi-MAI/Z-Image-Turbo (GGUF : jayn7) | DiT Q4_K_M, Qwen3-4B Q4, VAE ae | `745ec270db042409…` | **Apache-2.0** | OUI | DECLARED_ONLY |
| Anima 2B Turbo | anima_native | https://huggingface.co/circlestone-labs/Anima (amont : nvidia/Cosmos-Predict2-2B-Text2Image, gated) | DiT, Qwen3-0.6B, VAE Qwen | `7af498d10f308595…` (DiT) | **CircleStone Non-Commercial v1.2** | **Poids NON** - images générées : **OUI** (clause 2(e)) | **LICENSE_VERIFIED** |
| RealVisXL V5 | sdxl_checkpoint | https://huggingface.co/SG161222/RealVisXL_V5.0 | checkpoint fp16 | `6a35a7855770ae98…` | **OpenRAIL++** | OUI sous restrictions d'usage | DECLARED_ONLY |
| WAI Illustrious v17 | sdxl_checkpoint | https://huggingface.co/LyliaEngine/waiIllustriousSDXL_v170 (amont : OnomaAIResearch/Illustrious-xl-early-release-v0, FAIPL-1.0-SD) | checkpoint | `f116b0c78ff44146…` | **CDLA-Permissive-2.0 déclarée** - héritage amont FAIPL non résolu | à trancher | DECLARED_ONLY |
| Juggernaut XL v9 | sdxl_checkpoint | https://huggingface.co/RunDiffusion/Juggernaut-XL-v9 | checkpoint | `c9e3e68f89b8e386…` | **CreativeML OpenRAIL-M** | OUI sous restrictions ; **pas d'API payante** sans licence | DECLARED_ONLY |
| SDXL 1.0 | sdxl_checkpoint | https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0 | checkpoint | `31e35c80fc4829d1…` | **OpenRAIL++-M** | OUI sous restrictions | **LICENSE_VERIFIED** |
| DreamShaper 8 | sd15_checkpoint | https://huggingface.co/Lykon/DreamShaper | checkpoint | `879db523c30d3b90…` | `other` (aucun texte) | indéterminé | **CONFLICTING_EVIDENCE** |
| Realistic Vision V6 | sd15_checkpoint | https://huggingface.co/SG161222/Realistic_Vision_V6.0_B1_noVAE | checkpoint fp16 | `c48bfd159cd7a650…` | **CreativeML OpenRAIL-M** | OUI sous restrictions | DECLARED_ONLY |

## Droits sur les images générées

- **Anima 2B** : la licence indique explicitement que les Outputs peuvent être utilisés à toute fin, y compris commerciale (« You may use Outputs for any purpose (including for commercial purposes) »), sans revendication de propriété par CircleStone.
- **Juggernaut XL v9** : restriction documentée sur le déploiement en API payante.
- **Les autres modèles** : aucune disposition explicite trouvée dans leurs cartes - **NOT_DOCUMENTED** (ce n'est pas une interdiction, mais un point à vérifier auprès de l'auteur avant un usage commercial des images).

## Composants additionnels sans provenance

`flux2-vae.safetensors`, `qwen_3_06b_base.safetensors`, `qwen_image_vae.safetensors`, `anima-turbo-v1.2b.safetensors` : provenance et licence **UNKNOWN**. `ae.safetensors` : auto-déclaré FLUX.1 Autoencoder (Black Forest Labs, Apache-2.0) - **PARTIALLY_VERIFIED**.

## Conditions d'accès

Aucun des dix modèles n'est déclaré « gated » dans le catalogue actuel, mais les modèles amont de certains dérivés le sont (`nvidia/Cosmos-Predict2-2B-Text2Image`, `FLUX.2-klein-9B`). Aucun token n'est stocké dans ce dépôt : si une source exige une authentification, utilisez `HF_TOKEN` dans votre environnement.

## Installation

1. Consultez la page officielle du modèle et lisez sa licence.
2. Téléchargez les fichiers (manuellement ou avec le script de téléchargement explicite du projet).
3. Placez-les dans la racine `AI_MODELS_ROOT` selon `storage_layout` du catalogue.
4. Vérifiez avec `node scripts/validate_models.mjs` (ComfyUI démarré).

Les hashes complets figurent dans les manifestes locaux `<poids>.manifest.json` lorsqu'ils existent.
