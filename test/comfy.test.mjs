import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createComfyClient } from '../src/comfy.mjs'

const OBJECT_INFO = {
  CheckpointLoaderSimple: { input: { required: { ckpt_name: [['sdxl.safetensors']] } } },
  UNETLoader: { input: { required: { unet_name: [['plain.safetensors']], weight_dtype: [[]] } } },
  UnetLoaderGGUF: { input: { required: { unet_name: [['ideogram-Q2.gguf', 'ideogram-Q3.gguf']] } } },
  CLIPLoader: { input: { required: { clip_name: [['qwen3vl.safetensors']], type: [['ideogram4']] } } },
  VAELoader: { input: { required: { vae_name: [['flux2-vae.safetensors']] } } },
  LoraLoader: { input: { required: { lora_name: [['magic.safetensors']] } } },
}

const fetchImpl = async () => new Response(JSON.stringify(OBJECT_INFO), {
  status: 200,
  headers: { 'content-type': 'application/json' },
})

describe('client ComfyUI', () => {
  it('inventorie aussi les GGUF exposés par UnetLoaderGGUF', async () => {
    const client = createComfyClient({ baseUrl: 'http://127.0.0.1:1', host: '127.0.0.1', port: 1 }, { fetchImpl })
    const inventory = await client.inventory()
    assert.deepEqual(inventory.unets, ['plain.safetensors', 'ideogram-Q2.gguf', 'ideogram-Q3.gguf'])
    assert.deepEqual(inventory.checkpoints, ['sdxl.safetensors'])
    assert.deepEqual(inventory.clips, ['qwen3vl.safetensors'])
    assert.deepEqual(inventory.vaes, ['flux2-vae.safetensors'])
    assert.deepEqual(inventory.loras, ['magic.safetensors'])
  })

  it('retourne un état honnête quand ComfyUI est injoignable', async () => {
    const failing = async () => { throw new Error('ECONNREFUSED') }
    const client = createComfyClient({ baseUrl: 'http://127.0.0.1:1', host: '127.0.0.1', port: 1 }, { fetchImpl: failing })
    const status = await client.status()
    assert.equal(status.reachable, false)
    assert.equal(status.version, null)
    assert.match(status.error, /ECONNREFUSED/)
    assert.equal(await client.inventory(), null)
  })
})
