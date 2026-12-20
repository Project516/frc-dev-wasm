import { assertSupportedYear } from '@frc-dev-wasm/runtime'
import { FrameInput, openFrame } from './toolView'

// The WPILib Sim GUI built to WebAssembly, one build per season.
function simPage(year: string): string {
  return new URL(`${import.meta.env.BASE_URL}runtime/${year}/tools/simgui/index.html`, window.location.href).href
}

let current: FrameInput | undefined

class SimGuiInput extends FrameInput {
  constructor(year: string) {
    super('simgui', 'Simulation GUI')
    this.frame.src = simPage(year)
  }

  override dispose(): void {
    if (current === this) current = undefined
    super.dispose()
  }
}

export async function openSimGui(year: string): Promise<void> {
  assertSupportedYear(year)
  current = await openFrame('simgui', () => new SimGuiInput(year))
}

export function closeSimGui(): void {
  current?.close()
}

export function getSimFrame(): HTMLIFrameElement | undefined {
  return current?.frame
}
