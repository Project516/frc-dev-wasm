const KEY = 'frc-dev-wasm.javaDebug'

// The debugger's workbench services load with the workbench, so they are there from the next load once Java language support was on
export const javaDebugEnabled = () => localStorage.getItem(KEY) === 'on'

// Whether this window has them, which turning Java language support on does not change
export const javaDebugLoaded = javaDebugEnabled()

export function rememberJavaDebug(): void {
  localStorage.setItem(KEY, 'on')
}

export function forgetJavaDebug(): void {
  localStorage.removeItem(KEY)
}
