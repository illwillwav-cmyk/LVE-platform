import { describe, expect, it } from 'vitest'
import { FOLDERS, foldersSql, frontMatter, ILLUSTRATION, problems, publishSql, stepsFrom, targetRevision, toGuide, toSql, vendorImages } from './import-field-guides'

const MD = `---
title: "Add a camera"
category: cameras
tags: [OpenEye, ows, a, b, c, d, e, f, g, h]
status: "DRAFT — needs approval"
---

# Add a camera

**Applies to:** Apex 2.x

**Category:** cameras

## Summary

Use this when you add a camera.
Search terms: add camera, discovery

## Quick steps

1. Patch it in.
2. Add it.

## Tools / what to bring

- Laptop

## Full steps

### A. Mount

1. Mount it. VERIFY: height.
    - sub point
2. Seal it.

### Models

- **IP One:** note

## Wiring overview (in words)

Relay is dry.

## Done looks like

- Live video.

## Safety notes

- Ladder rules.

## VERIFY

- VERIFY: menu labels.

## Sources

- KB: https://example.com
`

describe('import-field-guides', () => {
  it('reads the front matter', () => {
    const { meta, body } = frontMatter(MD)
    expect(meta.title).toBe('Add a camera')
    expect(meta.category).toBe('cameras')
    expect(meta.tags).toEqual(['OpenEye', 'ows', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'])
    expect(body.startsWith('\n# Add a camera')).toBe(true)
  })

  it('maps the sections to one guide', () => {
    const g = toGuide(MD, 'openeye', 'openeye/01-x.md')
    expect(g.title).toBe('Add a camera')
    expect(g.summary).toBe('**Applies to:** Apex 2.x\n\nUse this when you add a camera.\nSearch terms: add camera, discovery'
      + '\n\nQuick steps:\n1. Patch it in.\n2. Add it.')
    expect(g.tools).toBe('- Laptop')
    expect(g.done).toBe('- Live video.')
    expect(g.tags).toEqual(['openeye', 'draft-review', 'ows', 'a', 'b', 'c', 'd', 'e', 'f', 'g'])
    expect(g.droppedTags).toEqual(['h'])
    expect(g.steps).toEqual([
      '**A. Mount**\nMount it. VERIFY: height.\n- sub point',
      'Seal it.',
      '**Models**\n- **IP One:** note',
      '**Wiring overview (in words)**\nRelay is dry.',
      '**Safety**\n- Ladder rules.',
      '**Check before approving (VERIFY)**\n- VERIFY: menu labels.\n- (Full steps) Mount it. VERIFY: height.',
      '**Sources**\n- KB: https://example.com',
    ])
    expect(problems(g, 'openeye')).toEqual([])
  })

  it('takes a separate Search terms section into the summary, before the quick steps', () => {
    const g = toGuide(MD.replace('## Quick steps', '## Search terms\n\nnvr, onvif\n\n## Quick steps'), 'openeye', 'f')
    expect(g.summary).toContain('discovery\n\nSearch terms: nvr, onvif\n\nQuick steps:')
  })

  it('keeps steps sections named "Steps — X" with X leading the first step', () => {
    expect(stepsFrom(['1. One', '', '2. Two'], 'JO Series')).toEqual(['**JO Series**\nOne', 'Two'])
  })

  it('refuses a price, an empty title, a bad category and an unknown system', () => {
    const g = toGuide(MD.replace('Seal it.', 'Seal it ($ 40 kit).').replace('"Add a camera"', '""').replace('category: cameras', 'category: video'), 'nvr', 'f')
    const why = problems(g, 'nvr')
    expect(why).toContain('empty title')
    expect(why.some((w) => w.startsWith('category "video"'))).toBe(true)
    expect(why.some((w) => w.startsWith('price pattern in step 2'))).toBe(true)
    expect(why.some((w) => w.startsWith('unknown system folder'))).toBe(true)
    expect(problems(toGuide(MD.replace('- Laptop', '- Laptop $5'), 'openeye', 'f'), 'openeye')[0]).toMatch(/^price pattern in tools/)
  })

  it('writes one transaction, as the author, quoting the text', () => {
    const g = toGuide(MD.replace('Seal it.', "Seal it, don't skip."), 'openeye', 'f')
    const sql = toSql([g], null)
    expect(sql).toMatch(/^begin;$/m)
    expect(sql).toMatch(/commit;\n$/)
    expect(sql).toContain(`json_build_object('sub', :'author', 'role', 'authenticated')`)
    expect(sql).toContain("set local role authenticated;")
    expect(sql).toContain("'Seal it, don''t skip.'")
    expect(sql).toContain("set status = 'submitted'")
    expect(toSql([g], '00000000-0000-0000-0000-000000000001')).toContain(`'sub', '00000000-0000-0000-0000-000000000001'`)
  })

  it('puts each directory in its folder', () => {
    expect(Object.keys(FOLDERS).sort()).toEqual(['2n', 'aiphone', 'altronix', 'assa-abloy', 'cabling', 'camera-models', 'company', 'hanwha',
      'locks', 'network', 'openeye', 'rbh-axiom', 'rbh-models', 'readers', 'unifi', 'verkada'])
    expect(FOLDERS['camera-models']).toBe('Camera models (Hanwha)')
    expect(FOLDERS['rbh-models']).toBe('RBH controllers and wiring')
    expect(Object.values(FOLDERS).every((f) => f === f.trim() && f.length <= 60)).toBe(true)
    expect(toGuide(MD, 'openeye', 'f').folder).toBe('OpenEye')
    expect(toGuide(MD, 'nvr', 'f').folder).toBeNull()
    expect(problems(toGuide(MD, 'nvr', 'f'), 'nvr')).toContain('no folder for the directory "nvr"')
    expect(toSql([toGuide(MD, '2n', 'f')], null)).toContain("folder = '2N intercoms' where id = v_rev")
  })

  it('--folders-sql sets the folder by title only where none is set, the guard off for that transaction only', () => {
    const sql = foldersSql([toGuide(MD.replace('"Add a camera"', `"Add a camera's"`), 'unifi', 'f')])
    expect(sql).toMatch(/^begin;\nalter table public.guide_revisions disable trigger guide_revisions_guard;$/m)
    expect(sql).toMatch(/enable trigger guide_revisions_guard;\ncommit;\n$/)
    expect(sql).toContain(`('Add a camera''s', 'UniFi')`)
    expect(sql).toContain('r.folder is null')
    expect(sql).toContain(`r.status in ('draft', 'submitted', 'sent_back', 'published')`)
  })

  it('--publish-sql publishes through the review call as an office reviewer, skipping with a notice', () => {
    const g = toGuide(MD, 'unifi', 'f')
    const sql = publishSql([g], '00000000-0000-0000-0000-000000000002')
    expect(sql).toContain(`json_build_object('sub', '00000000-0000-0000-0000-000000000002', 'role', 'authenticated')`)
    expect(sql).toContain('set local role authenticated;')
    expect(sql).toContain("is distinct from 'office'")
    expect(sql).toContain('perform public.publish_guide_revision(v_rev.id, false);')
    expect(sql).toContain("'Add a camera'")
    for (const why of ['already published', 'changed since the import', 'newest version is', 'not in LVE']) expect(sql).toContain(`skipped, ${why}`)
    expect(publishSql([g], null)).toContain(`json_build_object('sub', :'reviewer'`)
  })

  it('reads a vendor images.md by its header names, first table only', () => {
    const md = `# X\n\n| Guide file | Step | Image file | Caption | Vendor text | Source |\n|---|---|---|---|---|---|\n`
      + `| 01-x.md | B3 | [01-sB3.png](01-sB3.png) | Search results | "quote" | Source: Acme, manual, page 2 |\n\n## Steps with no vendor image\n\n| Guide | Step |\n|---|---|\n| 01-x.md | 4 |\n`
    expect(vendorImages(md)).toEqual([{ guide: '01-x.md', step: 'B3', image: '01-sB3.png', caption: 'Search results', source: 'Source: Acme, manual, page 2' }])
  })

  it('takes the pictures out of the steps, vendor first, then illustrations and diagrams, each captioned', () => {
    const md = MD.replace('1. Mount it. VERIFY: height.\n    - sub point', '1. Mount it. VERIFY: height.\n    - sub point\n\n    ![Illustration: Mount screen](screens/01-s1.png)')
      .replace('2. Seal it.', '2. Seal it.\n2a. Wipe it.\n2b. Dry it.\n\n### B. Wire\n\n1. Wire it.\n\n![Illustration: Wire screen](screens/01-s3.png)')
      .replace('Relay is dry.', 'Relay is dry.\n- [D01 relay](../diagrams/D01-relay.svg)')
    const vendor = [
      { guide: '01-x.md', step: '1', image: '01-s1.png', caption: 'Bracket', source: 'Source: Acme, manual, page 3' },
      { guide: '01-x.md', step: '2b', image: '01-s2b.png', caption: 'Cloth.', source: '' },
      { guide: '01-x.md', step: 'B1', image: '01-sB1.png', caption: 'Terminals', source: 'Source: Acme' },
      { guide: '01-x.md', step: '9', image: '01-s9.png', caption: 'Nowhere', source: '' },
    ]
    const g = toGuide(md, 'openeye', 'openeye/01-x.md', vendor)
    // the picture-only line under "1. Wire it." is no step of its own: its picture goes on the step before
    expect(g.steps.slice(0, 5)).toEqual(['**A. Mount**\nMount it. VERIFY: height.\n- sub point', 'Seal it.', '2a. Wipe it.\n2b. Dry it.', '**B. Wire**\nWire it.', '**Models**\n- **IP One:** note'])
    expect(g.steps).toContain('**Wiring overview (in words)**\nRelay is dry.')
    expect(g.steps.join('\n')).not.toMatch(/\]\(/)
    expect(g.images.map((m) => [m.step, m.src, m.name, m.caption])).toEqual([
      [0, 'openeye/vendor/01-s1.png', 'vendor-01-s1.png', 'Bracket. Source: Acme, manual, page 3'],
      [0, 'openeye/screens/01-s1.png', 'screen-01-s1.png', `${ILLUSTRATION}: Mount screen`],
      [2, 'openeye/vendor/01-s2b.png', 'vendor-01-s2b.png', 'Cloth.'],
      [3, 'openeye/vendor/01-sB1.png', 'vendor-01-sB1.png', 'Terminals. Source: Acme'],
      [3, 'openeye/screens/01-s3.png', 'screen-01-s3.png', `${ILLUSTRATION}: Wire screen`],
      [5, 'diagrams/D01-relay.svg', 'diagram-D01-relay.svg', 'Diagram: D01 relay'],
    ])
    expect(g.unplaced).toEqual(['01-s9.png (step "9")'])
    expect(problems({ ...g, images: [{ ...g.images[0], caption: 'Kit $ 40' }] }, 'openeye')[0]).toMatch(/^price pattern in caption of vendor-01-s1.png/)
  })

  it('attaches a diagram linked inside a sentence and keeps its label in the text', () => {
    const md = MD.replace('Relay is dry.', 'Relay is dry. Bus layout: [R02](../diagrams/R02-bus.svg), door: [R10](../diagrams/R10-door.svg).')
    const g = toGuide(md, 'rbh-models', 'rbh-models/01-x.md')
    expect(g.steps).toContain('**Wiring overview (in words)**\nRelay is dry. Bus layout: R02, door: R10.')
    expect(g.images.map((m) => [m.src, m.caption])).toEqual([
      ['diagrams/R02-bus.svg', 'Diagram: Relay is dry. Bus layout: R02, door: R10.'],
      ['diagrams/R10-door.svg', 'Diagram: Relay is dry. Bus layout: R02, door: R10.'],
    ])
  })

  it('takes the model folders: locks and readers as access control, rbh-models as RBH, camera-models as cameras', () => {
    for (const [folder, tag] of [['locks', 'access-control'], ['readers', 'access-control'], ['rbh-models', 'rbh'], ['camera-models', 'cameras']]) {
      const g = toGuide(MD, folder, `${folder}/01-x.md`)
      expect(g.tags[0]).toBe(tag)
      expect(problems(g, folder)).toEqual([])
    }
  })

  it('places "N (\"Heading\")" under a bold-line heading', () => {
    const md = MD.replace('## Full steps\n', '## Full steps\n\n**No power**\n1. Check the fuse.\n\n**No video**\n1. Check the cable.\n')
    const g = toGuide(md, 'openeye', 'f', [{ guide: 'f', step: '1 ("No video")', image: 'v.png', caption: 'Cable', source: '' }])
    expect(g.steps[g.images[0].step]).toBe('Check the cable.')
  })

  it('puts the pictures on the working copy, else the live version', () => {
    const r = (id: string, status: string, title = 'Add a camera', created_at = '2026-12-01') => ({ id, guide_id: 'g', title, status, author_id: 'a', created_at })
    expect(targetRevision([r('1', 'superseded'), r('2', 'published'), r('3', 'submitted', ' add a CAMERA ')], 'Add a camera')?.id).toBe('3')
    expect(targetRevision([r('1', 'superseded'), r('2', 'published')], 'Add a camera')?.id).toBe('2')
    expect(targetRevision([r('1', 'declined'), r('2', 'published', 'Other')], 'Add a camera')).toBeNull()
  })
})
