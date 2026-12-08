// Phone-only pre-capture experiment. Call on a worker thread, never the UI thread.
// Result: stage (0=selected window, 1=other selection, 2=cancel, 3=timeout,
// 4=busy, 5=create, 6=selection callback, 7=state callback, 8=mode,
// 9=present, 10=read selection, 11=release); sdkError retains native error.
#include <multimedia/player_framework/native_avscreen_capture.h>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <mutex>

namespace {
std::mutex lock;
std::condition_variable changed;
uintptr_t serial = 0, active = 0;
int result = -1, error = 0;
bool busy = false;
void finish(uintptr_t id, int stage, int code) {
    std::lock_guard<std::mutex> guard(lock);
    if (active != id || result != -1) return;
    result = stage; error = code; changed.notify_all();
}
void selected(OH_AVScreenCapture*, OH_AVScreenCapture_UserSelectionInfo* info, void* cookie) {
    int32_t type = -1;
    auto rc = OH_AVScreenCapture_GetCaptureTypeSelected(info, &type);
    finish(reinterpret_cast<uintptr_t>(cookie), rc ? 10 : (type == 1 ? 0 : 1), rc);
}
void state(OH_AVScreenCapture*, OH_AVScreenCaptureStateCode value, void* cookie) {
    if (value == OH_SCREEN_CAPTURE_STATE_CANCELED) finish(reinterpret_cast<uintptr_t>(cookie), 2, 0);
}
}
extern "C" int DshmPhonePickerStatus(int* sdkError) {
    uintptr_t id;
    {
        std::lock_guard<std::mutex> guard(lock);
        *sdkError = 0;
        if (busy) return 4;
        busy = true; id = active = ++serial; result = -1; error = 0;
    }
    auto* cap = OH_AVScreenCapture_Create();
    void* cookie = reinterpret_cast<void*>(id);
    int stage = 5, rc = 0;
    if (cap) {
        stage = 6; rc = OH_AVScreenCapture_SetSelectionCallback(cap, selected, cookie);
        if (!rc) { stage = 7; rc = OH_AVScreenCapture_SetStateCallback(cap, state, cookie); }
        if (!rc) {
            // No mission ID is guessed; only the system picker may select a window.
            // Zero-initialized mic and playback sample rates/channel counts: no audio input.
            OH_AVScreenCaptureConfig config{};
            config.captureMode = OH_CAPTURE_SPECIFIED_WINDOW;
            config.dataType = OH_ORIGINAL_STREAM;
            config.videoInfo.videoCapInfo.videoSource = OH_VIDEO_SOURCE_SURFACE_RGBA;
            config.videoInfo.videoCapInfo.videoFrameWidth = 720;
            config.videoInfo.videoCapInfo.videoFrameHeight = 1280;
            stage = 12; rc = OH_AVScreenCapture_Init(cap, config);
        }
        if (!rc) { stage = 8; rc = OH_AVScreenCapture_SetPickerMode(cap, OH_CAPTURE_PICKER_MODE_WINDOW_ONLY); }
        if (!rc) { stage = 9; rc = OH_AVScreenCapture_PresentPicker(cap); }
        if (!rc) {
            std::unique_lock<std::mutex> guard(lock);
            if (changed.wait_for(guard, std::chrono::seconds(20), []{ return result != -1; })) {
                stage = result; rc = error;
            } else stage = 3;
        }
    }
    { std::lock_guard<std::mutex> guard(lock); active = 0; }
    int release = cap ? OH_AVScreenCapture_Release(cap) : 0;
    { std::lock_guard<std::mutex> guard(lock); busy = release != 0; }
    *sdkError = release ? release : rc;
    return release ? 11 : stage;
}
