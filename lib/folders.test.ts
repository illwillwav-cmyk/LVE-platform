import { describe, expect, it } from 'vitest'
import { folderTree, inFolder, normalizePath, renameFolder } from '@/lib/folders'

describe('normalizePath', () => {
  it('trims parts and drops empty ones', () => {
    expect(normalizePath(' CCTV // Cameras / ')).toBe('CCTV/Cameras')
    expect(normalizePath('  /  ')).toBe('')
  })
})

describe('inFolder', () => {
  it('is the folder or below it, case-insensitive', () => {
    expect(inFolder('CCTV/Cameras/Domes', 'cctv/cameras')).toBe(true)
    expect(inFolder('CCTV/Cameras', 'CCTV/Cameras')).toBe(true)
    expect(inFolder('CCTV', 'CCTV/Cameras')).toBe(false)
  })
  it('never matches a folder that only shares a prefix (Review focus 3)', () => {
    expect(inFolder('CCTV/Cameras', 'CCTV/Cam')).toBe(false)
  })
  it('the top folder holds everything, even no category', () => {
    expect(inFolder('', '')).toBe(true)
    expect(inFolder('Access', ' / ')).toBe(true)
  })
})

describe('renameFolder', () => {
  it('renames the prefix on the folder and below', () => {
    expect(renameFolder('CCTV/Cameras/Domes', 'CCTV/Cameras', 'Video/Cams')).toBe('Video/Cams/Domes')
    expect(renameFolder('cctv/cameras', 'CCTV/Cameras', 'CCTV/IP Cameras')).toBe('CCTV/IP Cameras')
  })
  it('leaves CCTV/Cameras alone when CCTV/Cam is renamed (Review focus 3)', () => {
    expect(renameFolder('CCTV/Cameras', 'CCTV/Cam', 'X')).toBe('CCTV/Cameras')
    expect(renameFolder(' Access ', 'CCTV', 'X')).toBe(' Access ')
  })
  it('cuts by path segments, not string length, so a case change that changes length is safe', () => {
    // "İ".toLowerCase() is two characters: a length-based cut would eat the "/" or a letter
    expect(renameFolder('İSTANBUL/Cams', 'i̇stanbul', 'Turkey')).toBe('Turkey/Cams')
    expect(renameFolder('Video/İ/Domes', 'video/i̇', 'Video/I')).toBe('Video/I/Domes')
  })
  it('moves to the top when the new name is empty, and never renames the top', () => {
    expect(renameFolder('CCTV/Cameras', 'CCTV', '')).toBe('Cameras')
    expect(renameFolder('CCTV', '', 'X')).toBe('CCTV')
  })
})

describe('folderTree', () => {
  it('nests, sorts and counts items including descendants', () => {
    const tree = folderTree(['CCTV/Cameras/Domes', 'CCTV/Cameras', 'Access', 'cctv/NVRs', '', 'CCTV/Cameras/Domes'])
    expect(tree.map((n) => [n.name, n.count])).toEqual([['Access', 1], ['CCTV', 4]])
    const cctv = tree[1]
    expect(cctv.children.map((n) => [n.path, n.count])).toEqual([['CCTV/Cameras', 3], ['CCTV/NVRs', 1]])
    expect(cctv.children[0].children).toEqual([{ name: 'Domes', path: 'CCTV/Cameras/Domes', count: 2, children: [] }])
  })
  it('has no folders for no categories', () => {
    expect(folderTree(['', ' / '])).toEqual([])
  })
})
