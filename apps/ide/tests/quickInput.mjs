// VS Code moves the focus into a quick input (command palette, pick, input box) a moment after it shows,
// so keys a test sends before that are lost. Wait for this before typing into one or pressing Enter in it.
export function quickInputReady(page, timeout = 15_000) {
  return page.waitForSelector('.quick-input-widget:not([style*="display: none"]) .quick-input-box input:focus', { timeout })
}

// Opens the command palette and enters a command title. Keys typed before the palette has focus would go
// to whatever had it, such as an open editor, so the title is set on the palette's input.
export async function enterCommand(page, title, timeout = 15_000) {
  // Take focus back from tool iframes so F1 reaches the workbench
  await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined))
  await page.keyboard.press('F1')
  // F1 prefills ">" once the palette opens, so set the whole value instead of typing. A palette that
  // closes meanwhile fails here quickly, so callers can open it again.
  await (await quickInputReady(page, timeout)).fill(`> ${title}`, { timeout: 2_000 })
}
