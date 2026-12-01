// Catalogue folders come from an item's Category: "CCTV/Cameras/Domes" is three nested folders. No folders table.
// Matching is case-insensitive; "CCTV/Cam" is never inside "CCTV/Cameras".

export interface FolderNode {
  name: string
  path: string
  count: number // items in this folder and every folder below it
  children: FolderNode[]
}

// " CCTV // Cameras / " -> "CCTV/Cameras"
export const normalizePath = (input: string): string =>
  input.split('/').map((p) => p.trim()).filter(Boolean).join('/')

const segments = (path: string) => normalizePath(path).split('/').filter(Boolean)
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function inFolder(category: string, path: string): boolean {
  const p = segments(path), c = segments(category)
  return p.length <= c.length && p.every((name, i) => sameName(name, c[i]))
}

// The category with the folder `from` renamed to `to` (prefix-safe); a category outside `from` comes back unchanged.
// By path segments, never by string length: a case change can change a string's length ("İ" lowercases to two characters).
export function renameFolder(category: string, from: string, to: string): string {
  const f = segments(from)
  if (!f.length || !inFolder(category, from)) return category
  return [...segments(to), ...segments(category).slice(f.length)].join('/')
}

// The tree of every folder named by the categories, children sorted by name. The first spelling seen names a folder.
export function folderTree(categories: string[]): FolderNode[] {
  const root: FolderNode = { name: '', path: '', count: 0, children: [] }
  const index = new Map<string, FolderNode>()
  for (const category of categories) {
    const parts = normalizePath(category).split('/').filter(Boolean)
    let parent = root
    let path = ''
    for (const name of parts) {
      path = path ? `${path}/${name}` : name
      const key = path.toLowerCase()
      let node = index.get(key)
      if (!node) {
        node = { name, path: parent.path ? `${parent.path}/${name}` : name, count: 0, children: [] }
        index.set(key, node)
        parent.children.push(node)
      }
      node.count++
      parent = node
    }
  }
  const sort = (nodes: FolderNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    nodes.forEach((n) => sort(n.children))
  }
  sort(root.children)
  return root.children
}
