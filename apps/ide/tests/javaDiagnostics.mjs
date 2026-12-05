// Prints where the Java language server's diagnostics went, for a test that found none: what the server published
// and what the language client did with them (the host's serverDiagnostics and clientDiagnostics)
export async function printDiagnosticsReport(page) {
  const report = await page
    .evaluate(async () => ({ server: globalThis.frcDevWasmJava?.serverDiagnostics?.(), client: await globalThis.frcDevWasmJava?.clientDiagnostics?.() }))
    .catch((error) => ({ error: String(error) }))
  console.log(`diagnostics report: ${JSON.stringify(report, null, 1)}`)
}
