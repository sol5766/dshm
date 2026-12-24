#include "DirectDurableZstd.h"
#include <array>
#include <chrono>
#include <memory>
#include <zstd.h>

DirectDecodeStatus DecodeDurableZstd(
    const std::uint8_t* input, std::size_t inputSize,
    std::size_t outputLimit, std::vector<std::uint8_t>& output, std::size_t* firstFrameBytes,
    std::size_t deadlineMs) {
  if (input == nullptr || inputSize == 0 || outputLimit == 0) {
    return DirectDecodeStatus::Invalid;
  }

  std::unique_ptr<ZSTD_DCtx, decltype(&ZSTD_freeDCtx)> decoder(ZSTD_createDCtx(), ZSTD_freeDCtx);
  if (!decoder || ZSTD_isError(ZSTD_DCtx_setParameter(decoder.get(), ZSTD_d_windowLogMax, 23))) {
    return DirectDecodeStatus::Invalid;
  }

  std::vector<std::uint8_t> decoded;
  std::array<std::uint8_t, 32768> buffer{};
  const auto started = std::chrono::steady_clock::now();
  std::size_t offset = 0;
  std::size_t firstFrame = 0;
  while (offset < inputSize) {
    if (deadlineMs != 0) {
      const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
          std::chrono::steady_clock::now() - started).count();
      if (elapsed > static_cast<long long>(deadlineMs)) return DirectDecodeStatus::Invalid;
    }
    if (inputSize - offset < 4 || input[offset] != 0x28 || input[offset + 1] != 0xb5 ||
        input[offset + 2] != 0x2f || input[offset + 3] != 0xfd) {
      return DirectDecodeStatus::Invalid;
    }
    const auto frameSize = ZSTD_findFrameCompressedSize(input + offset, inputSize - offset);
    if (ZSTD_isError(frameSize) || frameSize == 0 || frameSize > inputSize - offset) {
      return DirectDecodeStatus::Invalid;
    }
    if (ZSTD_getFrameContentSize(input + offset, frameSize) == ZSTD_CONTENTSIZE_ERROR) {
      return DirectDecodeStatus::Invalid;
    }

    ZSTD_inBuffer compressed{input + offset, frameSize, 0};
    for (;;) {
      if (deadlineMs != 0) {
        const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
            std::chrono::steady_clock::now() - started).count();
        if (elapsed > static_cast<long long>(deadlineMs)) return DirectDecodeStatus::Invalid;
      }
      ZSTD_outBuffer bytes{buffer.data(), buffer.size(), 0};
      const auto previous = compressed.pos;
      const auto remaining = ZSTD_decompressStream(decoder.get(), &bytes, &compressed);
      if (ZSTD_isError(remaining)) {
        return DirectDecodeStatus::Invalid;
      }
      if (bytes.pos > outputLimit - decoded.size()) {
        return DirectDecodeStatus::TooLarge;
      }
      decoded.insert(decoded.end(), buffer.begin(), buffer.begin() + bytes.pos);
      if (remaining == 0) {
        if (compressed.pos != frameSize) {
          return DirectDecodeStatus::Invalid;
        }
        break;
      }
      if (compressed.pos == previous && bytes.pos == 0) {
        return DirectDecodeStatus::Invalid;
      }
    }
    if (offset == 0) firstFrame = decoded.size();
    offset += frameSize;
  }

  output.swap(decoded);
  if (firstFrameBytes != nullptr) *firstFrameBytes = firstFrame;
  return DirectDecodeStatus::Ok;
}
