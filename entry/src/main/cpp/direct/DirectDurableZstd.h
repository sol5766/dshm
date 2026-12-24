#pragma once
#include <cstddef>
#include <cstdint>
#include <vector>

enum class DirectDecodeStatus {
  Ok,
  Invalid,
  TooLarge
};

DirectDecodeStatus DecodeDurableZstd(
    const std::uint8_t* input, std::size_t inputSize,
    std::size_t outputLimit, std::vector<std::uint8_t>& output, std::size_t* firstFrameBytes = nullptr,
    std::size_t deadlineMs = 0);
