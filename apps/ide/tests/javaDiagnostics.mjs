// Where the Java language server's diagnostics went, for a test that found none: what the server published and
// what the language client did with them (the host's serverDiagnostics and clientDiagnostics)

// Has the host note the server's diagnostics notifications; call it before the server starts
export const traceDiagnostics = (page) => page.evaluate(() => localStorage.setItem('frc-dev-wasm.java-trace-diagnostics', '1'))

export async function printDiagnosticsReport(page) {
  const report = await page
    .evaluate(async () => ({ server: globalThis.frcDevWasmJava?.serverDiagnostics?.(), client: await globalThis.frcDevWasmJava?.clientDiagnostics?.() }))
    .catch((error) => ({ error: String(error) }))
  console.log(`diagnostics report: ${JSON.stringify(report, null, 1)}`)
}
