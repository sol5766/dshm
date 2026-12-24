#pragma once

#include <fcntl.h>
#include <string>
#include <unistd.h>
#include <utility>
#include <vector>

namespace dsh::posix {
inline constexpr std::size_t kMaxAbsolutePath = 4096;
inline constexpr std::size_t kMaxComponent = 255;
constexpr int kOpenDirectory = O_PATH | O_NOFOLLOW | O_CLOEXEC | O_DIRECTORY;
constexpr int kListDirectory = O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_DIRECTORY;
constexpr int kOpenFile = O_RDONLY | O_NOFOLLOW | O_CLOEXEC | O_NONBLOCK;

class Descriptor {
 public:
  explicit Descriptor(int fd = -1) : fd_(fd) {}
  Descriptor(const Descriptor&) = delete;
  Descriptor& operator=(const Descriptor&) = delete;
  Descriptor(Descriptor&& other) noexcept : fd_(other.Release()) {}
  Descriptor& operator=(Descriptor&& other) noexcept {
    if (this != &other) {
      Reset();
      fd_ = other.Release();
    }
    return *this;
  }
  ~Descriptor() { Reset(); }
  int Get() const { return fd_; }
  int Release() { return std::exchange(fd_, -1); }

 private:
  void Reset() {
    if (fd_ >= 0) close(fd_);
    fd_ = -1;
  }
  int fd_;
};

inline bool ValidUtf8(const std::string& text) {
  for (std::size_t offset = 0; offset < text.size();) {
    const auto lead = static_cast<unsigned char>(text[offset++]);
    if (lead <= 0x7f) continue;
    if (lead < 0xc2 || lead > 0xf4) return false;
    const std::size_t continuation = lead < 0xe0 ? 1 : (lead < 0xf0 ? 2 : 3);
    if (continuation > text.size() - offset) return false;
    const auto second = static_cast<unsigned char>(text[offset]);
    if ((lead == 0xe0 && second < 0xa0) || (lead == 0xed && second >= 0xa0) ||
        (lead == 0xf0 && second < 0x90) || (lead == 0xf4 && second >= 0x90)) {
      return false;
    }
    for (std::size_t i = 0; i < continuation; ++i) {
      if ((static_cast<unsigned char>(text[offset++]) & 0xc0) != 0x80) return false;
    }
  }
  return true;
}

inline bool ValidComponent(const std::string& segment) {
  return !segment.empty() && segment.size() <= kMaxComponent &&
      segment != "." && segment != ".." && segment.find('/') == std::string::npos &&
      segment.find('\\') == std::string::npos && segment.find('\0') == std::string::npos &&
      ValidUtf8(segment);
}

inline bool SplitAbsolute(const std::string& value, std::vector<std::string>& result) {
  if (value.size() < 2 || value.size() > kMaxAbsolutePath || value.front() != '/') return false;
  std::size_t offset = 1;
  while (offset <= value.size()) {
    const std::size_t end = value.find('/', offset);
    std::string component = value.substr(offset, end - offset);
    if (!ValidComponent(component) || result.size() == 40) return false;
    result.push_back(std::move(component));
    if (end == std::string::npos) return true;
    offset = end + 1;
  }
  return false;
}

inline Descriptor OpenAbsoluteDirectory(const std::vector<std::string>& path) {
  Descriptor directory(open("/", kOpenDirectory));
  for (const auto& segment : path) {
    if (directory.Get() < 0) break;
    directory = Descriptor(openat(directory.Get(), segment.c_str(), kOpenDirectory));
  }
  return directory;
}

}
