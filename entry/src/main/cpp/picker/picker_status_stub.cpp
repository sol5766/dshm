// Panel-only builds need discoverLocalDebug/testLocalPort; the screen-capture
// picker status probe is intentionally not shipped to tablet/2in1.
extern "C" int DshmPhonePickerStatus(int* sdkError) {
  if (sdkError != nullptr) *sdkError = 0;
  return 31;
}
