import { unzipSync } from 'fflate'
import type * as vscode from 'vscode'

// Where Gradle writes what annotation processors generate, and where the Java extension looks for it
export const GENERATED_SOURCES = 'build/generated/sources/annotationProcessor/java/main'

// The `.java` files of a build's jar are the processors' output: the compile reads the project's own sources from a zip
function generatedIn(jar: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(jar, { filter: (file) => file.name.endsWith('.java') })
}

async function filesUnder(api: typeof vscode, dir: vscode.Uri, prefix = ''): Promise<string[]> {
  const entries = await api.workspace.fs.readDirectory(dir).then(undefined, () => [] as [string, vscode.FileType][])
  const found = entries.map(([name, type]) => (type === api.FileType.Directory ? filesUnder(api, api.Uri.joinPath(dir, name), `${prefix}${name}/`) : [`${prefix}${name}`]))
  return (await Promise.all(found)).flat()
}

/** Makes the generated sources folder hold what the build's processors wrote, changing only the files that differ. */
export async function writeGeneratedSources(api: typeof vscode, root: vscode.Uri, jar: Uint8Array, log: (text: string) => void): Promise<void> {
  const dir = api.Uri.joinPath(root, GENERATED_SOURCES)
  // A file that fails is logged and the others are still written; the language server lacks it until the next build
  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      log(`Generated sources were not written: ${String(error)}\n`)
    }
  }
  let generated: Record<string, Uint8Array> | undefined
  await attempt(async () => (generated = generatedIn(jar)))
  // An unreadable jar leaves the folder as it is, rather than emptying it
  if (!generated) return
  const existing = await filesUnder(api, dir)
  for (const name of existing) if (!(name in generated)) await attempt(() => Promise.resolve(api.workspace.fs.delete(api.Uri.joinPath(dir, name))))
  if (Object.keys(generated).length === 0 && existing.length > 0) await attempt(() => Promise.resolve(api.workspace.fs.delete(dir, { recursive: true })))
  for (const [name, data] of Object.entries(generated)) {
    const file = api.Uri.joinPath(dir, name)
    await attempt(async () => {
      const before = existing.includes(name) ? await api.workspace.fs.readFile(file).then(undefined, () => undefined) : undefined
      if (before && before.length === data.length && before.every((byte, i) => byte === data[i])) return
      await api.workspace.fs.createDirectory(api.Uri.joinPath(file, '..'))
      await api.workspace.fs.writeFile(file, data)
    })
  }
}
