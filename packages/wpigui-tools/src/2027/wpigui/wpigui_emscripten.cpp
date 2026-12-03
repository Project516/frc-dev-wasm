// Browser parts of wpigui: the frame rate limits, input tracking, drawing while hidden and OpenURL.

#include <emscripten.h>

#include <string>

#include "wpi/gui/wpigui_openurl.hpp"

// When the user last used the page, in emscripten_get_now() time. A connected
// gamepad counts as in use.
EM_JS(double, wpiguiLastInputMs, (), {
  return Module.frcGamepads?.size ? performance.now() : Module.frcLastInput ?? -Infinity;
});

// The IDE marks the frame of a tab that is not shown, see toolView.ts.
EM_JS(int, wpiguiHidden, (), {
  const frame = window.frameElement;
  return frame && frame.hasAttribute('data-hidden') ? 1 : 0;
});

namespace {
const int kTrackInput = [] {
  EM_ASM({
    const mark = () => { Module.frcLastInput = performance.now(); };
    for (const type of ['pointerdown', 'pointermove', 'wheel', 'keydown']) {
      window.addEventListener(type, mark, { capture: true, passive: true });
    }
    Module.frcGamepads = new Set((navigator.getGamepads ? Array.from(navigator.getGamepads()) : []).filter(Boolean).map((g) => g.index));
    window.addEventListener('gamepadconnected', (e) => Module.frcGamepads.add(e.gamepad.index));
    window.addEventListener('gamepaddisconnected', (e) => Module.frcGamepads.delete(e.gamepad.index));
  });
  return 0;
}();

constexpr double kHiddenDrawMs = 250;
}  // namespace

// A hidden page keeps running its frames, which carry the driver station, but is not seen.
extern "C" bool wpiguiSkipDraw() {
  static double lastDraw = -kHiddenDrawMs;
  double now = emscripten_get_now();
  if (wpiguiHidden() && now - lastDraw < kHiddenDrawMs) {
    return true;
  }
  lastDraw = now;
  return false;
}

namespace wpi {

// Minimum time between frames, see the main loop in wpigui.cpp.
double wpiguiMinFrameMs = 0;
// The same after a second without input.
double wpiguiIdleFrameMs = 0;

void gui::OpenURL(const std::string& url) {
  EM_ASM({ window.open(UTF8ToString($0), '_blank'); }, url.c_str());
}

}  // namespace wpi
