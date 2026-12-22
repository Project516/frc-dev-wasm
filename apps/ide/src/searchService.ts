import type { IEditorOverrideServices } from '@codingame/monaco-vscode-api'
import { SyncDescriptor } from '@codingame/monaco-vscode-api/vscode/vs/platform/instantiation/common/descriptors'
import { ISearchService } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/search/common/search.service'
import getSearchServiceOverride from '@codingame/monaco-vscode-search-service-override'
import { match, type IExpression } from '@codingame/monaco-vscode-api/vscode/vs/base/common/glob'
import { ResourceSet } from '@codingame/monaco-vscode-api/vscode/vs/base/common/map'
import { splitLines } from '@codingame/monaco-vscode-api/vscode/vs/base/common/strings'
import type { URI } from '@codingame/monaco-vscode-api/vscode/vs/base/common/uri'
import { Range } from '@codingame/monaco-vscode-api/vscode/vs/editor/common/core/range'
import { TextSearchMatch, type ITextSearchPreviewOptions } from '@codingame/monaco-vscode-api/vscode/vs/workbench/services/search/common/search'

const INDEX_TIMEOUT_MS = 60_000
const POLL_MS = 25

interface WorkspaceProvider {
  isInitialized?: boolean
  cachedFiles: Iterable<URI>
  fileService: { readFile(uri: URI): Promise<{ value: { toString(): string } }> }
  searchInFile(uri: URI, regexp: RegExp, query: SearchQuery, token?: { isCancellationRequested: boolean }): Promise<TextSearchMatch[]>
  textSearch(...args: unknown[]): Promise<unknown>
  fileSearch(...args: unknown[]): Promise<unknown>
}

interface SearchQuery {
  folderQueries?: { folder: URI; includePattern?: IExpression }[]
  includePattern?: IExpression
  maxResults?: number
  previewOptions?: ITextSearchPreviewOptions
}

interface SearchResult {
  results?: { resource: URI }[]
  limitHit?: boolean
}

// Whether a file is under one of the query's folders and matches its include patterns, which are
// relative to the folder. findFiles sends its pattern this way.
function included(query: SearchQuery, resource: URI): boolean {
  const folders = query.folderQueries ?? []
  if (folders.length === 0) return !query.includePattern || match(query.includePattern, resource.path)
  return folders.some(({ folder, includePattern }) => {
    const root = folder.path.replace(/\/?$/, '/')
    if (!resource.path.startsWith(root)) return false
    const relative = resource.path.slice(root.length)
    return [includePattern, query.includePattern].every((pattern) => !pattern || match(pattern, relative))
  })
}

// The same matches as the provider's searchInFile, which splits the whole file again for each one
async function searchInFile(
  this: WorkspaceProvider,
  uri: URI,
  regexp: RegExp,
  query: SearchQuery,
  token?: { isCancellationRequested: boolean }
): Promise<TextSearchMatch[]> {
  const text = await this.fileService.readFile(uri).then(
    (file) => file.value.toString(),
    () => ''
  )
  const results: TextSearchMatch[] = []
  if (!text) return results
  let lines: string[] | undefined
  let line = 0
  let lineStart = 0
  let lineEnd = text.indexOf('\n')
  // Matches come in order, so the line only moves forward
  const position = (offset: number): [line: number, column: number] => {
    for (; lineEnd >= 0 && lineEnd < offset; line++) {
      lineStart = lineEnd + 1
      lineEnd = text.indexOf('\n', lineStart)
    }
    return [line, offset - lineStart]
  }
  regexp.lastIndex = 0
  for (let found; !token?.isCancellationRequested && (found = regexp.exec(text)); ) {
    lines ??= splitLines(text)
    const [startLine, startColumn] = position(found.index)
    const [endLine, endColumn] = position(found.index + found[0].length)
    results.push(new TextSearchMatch(lines[startLine] ?? '', new Range(startLine, startColumn, endLine, endColumn), query.previewOptions))
    if (found[0].length === 0) regexp.lastIndex++
    if (results.length >= (query.maxResults || 10_000)) break
  }
  return results
}

type SearchServiceClass = new (...args: unknown[]) => { registerSearchResultProvider(...args: unknown[]): unknown }

// The workspace provider indexes every file in the background after the search service is created
// and throws "Search provider not initialized" until that finishes. Searches wait for the index.
// It also leaves out the query's folders and include patterns, so a text search gets only the files they
// include, and the files that a file search finds are filtered by them.
function waitForIndex(provider: WorkspaceProvider) {
  // The provider's own Set compares URI objects, so each change event would add a file again
  provider.cachedFiles = new ResourceSet([...provider.cachedFiles])
  provider.searchInFile = searchInFile
  const indexed = async () => {
    for (const start = Date.now(); !provider.isInitialized && Date.now() - start < INDEX_TIMEOUT_MS; ) {
      await new Promise((resolve) => setTimeout(resolve, POLL_MS))
    }
  }
  for (const method of ['textSearch', 'fileSearch'] as const) {
    const original = provider[method]
    provider[method] = async (...args) => {
      await indexed()
      // The limit applies to what is left after filtering
      const [query, ...rest] = args as [SearchQuery, ...unknown[]]
      const files = method === 'textSearch' ? [...provider.cachedFiles].filter((file) => included(query, file)) : provider.cachedFiles
      const target = Object.create(provider, { cachedFiles: { value: files } })
      const result = (await original.call(target, { ...query, maxResults: undefined }, ...rest)) as SearchResult
      if (result?.results) {
        const found = result.results.filter((file) => included(query, file.resource))
        result.limitHit = query.maxResults !== undefined && found.length > query.maxResults
        result.results = result.limitHit ? found.slice(0, query.maxResults) : found
      }
      return result
    }
  }
}

export function getSearchServices(): IEditorOverrideServices {
  const services = getSearchServiceOverride()
  const key = ISearchService.toString()
  const descriptor = services[key] as SyncDescriptor<unknown>
  class SearchService extends (descriptor.ctor as SearchServiceClass) {
    override registerSearchResultProvider(...args: unknown[]) {
      const provider = args[2] as WorkspaceProvider
      if ('isInitialized' in provider) waitForIndex(provider)
      return super.registerSearchResultProvider(...args)
    }
  }
  return {
    ...services,
    [key]: new SyncDescriptor(SearchService, descriptor.staticArguments, descriptor.supportsDelayedInstantiation)
  }
}
