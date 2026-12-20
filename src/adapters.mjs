/**
 * Internal generation adapters, one per architecture family.
 *
 * The graphs are ported from the validated AI-Lab benchmark script
 * (AI_LAB/03_SHARED_TOOLS/scripts/run_test_matrix.py) - not from LU - and each
 * adapter declares the parameters it really supports. An agent never sees a
 * graph: it passes model_id + prompt (+ optional params).
 *
 * Component loader node ids are fixed by convention:
 *   checkpoint models : "1" = CheckpointLoaderSimple (model 0, clip 1, vae 2)
 *   split models      : "1" = diffusion loader, "2" = clip loader, "3" = vae loader
 */

const COMMON = ['prompt', 'negative_prompt', 'seed', 'width', 'height', 'steps', 'cfg', 'sampler', 'scheduler', 'filename_prefix']

function textEncode(clipRef, prompt, negative) {
  return {
    pos: { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: clipRef } },
    neg: { class_type: 'CLIPTextEncode', inputs: { text: negative, clip: clipRef } },
  }
}

function sampler({ seed, steps, cfg, sampler, scheduler, model, positive, negative, latent }) {
  return {
    class_type: 'KSampler',
    inputs: {
      seed, steps, cfg, sampler_name: sampler, scheduler, denoise: 1.0,
      model, positive, negative, latent_image: latent,
    },
  }
}

function checkpointGraph({ ckpt, p, tiled }) {
  const text = textEncode(['1', 1], p.prompt, p.negative_prompt)
  return {
    1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
    2: { class_type: 'EmptyLatentImage', inputs: { width: p.width, height: p.height, batch_size: 1 } },
    3: text.pos,
    4: text.neg,
    5: sampler({ ...p, model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent: ['2', 0] }),
    6: tiled
      ? { class_type: 'VAEDecodeTiled', inputs: { samples: ['5', 0], vae: ['1', 2], tile_size: 512, overlap: 64, temporal_size: 64, temporal_overlap: 8 } }
      : { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: { class_type: 'SaveImage', inputs: { filename_prefix: p.filename_prefix, images: ['6', 0] } },
  }
}

function splitGraph({ diffusion, clip, vae, clipType, p, latentType = 'EmptyLatentImage' }) {
  const text = textEncode(['2', 0], p.prompt, p.negative_prompt)
  return {
    1: { class_type: diffusion.loader, inputs: { [diffusion.input]: diffusion.name, ...(diffusion.loader === 'UNETLoader' ? { weight_dtype: 'default' } : {}) } },
    2: { class_type: clip.loader, inputs: { [clip.input]: clip.name, type: clipType } },
    3: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    4: text.pos,
    5: text.neg,
    6: { class_type: latentType, inputs: { width: p.width, height: p.height, batch_size: 1 } },
    7: sampler({ ...p, model: ['1', 0], positive: ['4', 0], negative: ['5', 0], latent: ['6', 0] }),
    8: { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['3', 0] } },
    9: { class_type: 'SaveImage', inputs: { filename_prefix: p.filename_prefix, images: ['8', 0] } },
  }
}

export const ADAPTERS = {
  sd15: {
    label: 'Stable Diffusion 1.5 (checkpoint)',
    family: 'SD1.5',
    requires: ['checkpoint'],
    params: COMMON,
    build({ components, p }) {
      return checkpointGraph({ ckpt: components.checkpoint, p, tiled: false })
    },
  },
  sdxl: {
    label: 'SDXL (checkpoint)',
    family: 'SDXL',
    requires: ['checkpoint'],
    params: COMMON,
    build({ components, p }) {
      return checkpointGraph({ ckpt: components.checkpoint, p, tiled: true })
    },
  },
  anima: {
    label: 'Anima native (DiT)',
    family: 'DiT',
    requires: ['diffusion_model', 'text_encoder', 'vae'],
    params: COMMON,
    build({ components, p }) {
      return splitGraph({
        diffusion: { loader: 'UNETLoader', input: 'unet_name', name: components.diffusion_model },
        clip: { loader: 'CLIPLoader', input: 'clip_name', name: components.text_encoder },
        vae: components.vae,
        clipType: 'cosmos',
        p,
      })
    },
  },
  flux2_klein: {
    label: 'FLUX.2 Klein (GGUF)',
    family: 'DiT',
    requires: ['diffusion_model', 'text_encoder', 'vae'],
    params: COMMON,
    build({ components, p }) {
      return splitGraph({
        diffusion: { loader: 'UnetLoaderGGUF', input: 'unet_name', name: components.diffusion_model },
        clip: { loader: 'CLIPLoaderGGUF', input: 'clip_name', name: components.text_encoder },
        vae: components.vae,
        clipType: 'flux2',
        p,
      })
    },
  },
  z_image: {
    label: 'Z-Image Turbo (GGUF)',
    family: 'DiT',
    requires: ['diffusion_model', 'text_encoder', 'vae'],
    params: COMMON,
    build({ components, p }) {
      return splitGraph({
        diffusion: { loader: 'UnetLoaderGGUF', input: 'unet_name', name: components.diffusion_model },
        clip: { loader: 'CLIPLoaderGGUF', input: 'clip_name', name: components.text_encoder },
        vae: components.vae,
        clipType: 'stable_diffusion',
        p,
      })
    },
  },
  qwen_image: {
    label: 'Qwen-Image 2.1',
    family: 'Qwen',
    requires: ['diffusion_model', 'text_encoder', 'vae'],
    params: COMMON,
    // Graphe construit sur le jeu de composants officiel ; validé par le test réel.
    build({ components, p }) {
      return splitGraph({
        diffusion: { loader: 'UNETLoader', input: 'unet_name', name: components.diffusion_model },
        clip: { loader: 'CLIPLoader', input: 'clip_name', name: components.text_encoder },
        vae: components.vae,
        clipType: 'qwen_image',
        p,
      })
    },
  },
}

/** Parameters really supported by an adapter. */
export function adapterParams(name) {
  return ADAPTERS[name]?.params ?? []
}

/** Structural check used at startup and in tests. */
export function validateAdapter(name, graph) {
  const errors = []
  const nodes = Object.entries(graph ?? {})
  if (nodes.length === 0) errors.push('graphe vide')
  const ids = new Set(nodes.map(([id]) => id))
  for (const [id, node] of nodes) {
    if (!node.class_type) errors.push(`nœud ${id} sans class_type`)
    for (const [input, value] of Object.entries(node.inputs ?? {})) {
      if (Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && !ids.has(value[0])) {
        errors.push(`nœud ${id}.${input} référence ${value[0]} absent`)
      }
    }
  }
  if (!nodes.some(([, node]) => node.class_type === 'SaveImage')) errors.push('aucun SaveImage')
  return { adapter: name, ok: errors.length === 0, errors }
}
