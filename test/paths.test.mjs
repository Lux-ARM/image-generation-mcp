import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { resolveWithin, safeFileName } from '../src/paths.mjs'

describe('chemins autorisés', () => {
  it('accepte un chemin relatif sous la racine', () => {
    const root = 'C:\\data\\out'
    assert.equal(resolveWithin(root, 'job_1\\image.png'), 'C:\\data\\out\\job_1\\image.png')
  })

  it('refuse toute sortie par ..', () => {
    assert.throws(() => resolveWithin('C:\\data\\out', '..\\secret.png'), /hors du répertoire autorisé/)
    assert.throws(() => resolveWithin('C:\\data\\out', 'job\\..\\..\\secret.png'), /hors du répertoire autorisé/)
  })

  it('refuse un chemin absolu hors racine', () => {
    assert.throws(() => resolveWithin('C:\\data\\out', 'C:\\Windows\\win.ini'), /hors du répertoire autorisé/)
  })

  it('refuse sans racine configurée', () => {
    assert.throws(() => resolveWithin(null, 'x'), /non configuré/)
  })

  it('nettoie un nom de fichier', () => {
    assert.equal(safeFileName('a/b:c*.png'), 'a_b_c_.png')
    assert.equal(safeFileName(''), 'file')
  })
})
