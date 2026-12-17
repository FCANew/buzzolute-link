// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/preferences', () => ({ Preferences: { get: async () => ({ value: null }), set: async () => {}, remove: async () => {} } }))

describe('copy formats', async () => {
  const { BUZZ } = await import('../store')
  const { formatLink, formatPack, packTitle } = await import('../share')
  const pack = BUZZ[1]
  const clip = pack.links[0]

  it('one clip = title then a clean short link', () => {
    expect(formatLink(clip)).toBe(`${clip.title}\nhttps://youtu.be/${clip.videoId}`)
  })

  it('a pack = heading with count, then every clip numbered with its link', () => {
    const text = formatPack(pack)
    const lines = text.split('\n')
    expect(lines[0]).toBe(`Buzzolution ${pack.name} (${pack.links.length} คลิป)`)
    expect(text).toContain(`1. ${pack.links[0].title}\nhttps://youtu.be/${pack.links[0].videoId}`)
    expect(text.match(/https:\/\/youtu\.be\//g)).toHaveLength(pack.links.length)
    expect(text).not.toContain('feature=')
  })

  it('CEP packs keep their own name', () => {
    expect(packTitle({ id: 'cep-2026-12', name: 'CEP ธันวาคม 2026', kind: 'cep', links: [] })).toBe('CEP ธันวาคม 2026')
  })
})
