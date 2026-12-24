#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

inline constexpr std::size_t kDirectMaxBytes = 8 * 1024 * 1024;
// Durable v4 session sources alone may use the larger length cap. The class is
// re-derived here from the resolved relative path, never from an ArkTS argument.
inline constexpr std::size_t kDirectMaxSessionBytes = 16 * 1024 * 1024;
inline constexpr std::size_t kDirectMaxReadDeadlineMs = 60 * 1000;
inline constexpr std::size_t kDirectMaxEntries = 8192;
inline constexpr std::size_t kDirectMaxDepth = 16;
inline constexpr std::size_t kDirectMaxComponent = 255;
inline constexpr std::size_t kDirectMaxPath = 4096;
inline constexpr std::size_t kDirectMaxStamp = 4096;

enum class DirectEntryKind { File, Directory };

struct DirectEntry {
  std::string name;
  DirectEntryKind kind;
};

struct DirectFileIdentity {
  std::uint64_t device;
  std::uint64_t inode;
  std::uint64_t size;
  std::int64_t mtimeSeconds;
  std::int64_t mtimeNanos;
  std::int64_t ctimeSeconds;
  std::int64_t ctimeNanos;

  bool operator==(const DirectFileIdentity&) const = default;
};

class DirectHome {
 public:
  static std::unique_ptr<DirectHome> Open(const std::string& path);
  ~DirectHome();
  DirectHome(const DirectHome&) = delete;
  DirectHome& operator=(const DirectHome&) = delete;

  bool List(const std::vector<std::string>& path, std::size_t limit,
      std::vector<DirectEntry>& output, std::string& stamp) const;
  bool ProbeSessionDirectory(const std::string& project, const std::string& name,
      bool& present, std::string& stamp) const;
  bool Read(const std::vector<std::string>& path, std::size_t limit, bool prefix,
      std::vector<std::uint8_t>& output, std::string& stamp) const;
  // One lease owns the stored bytes and, for a zstd session source, the decoded
  // bytes as well, so the 16 MiB class cannot be claimed by a separate decode call.
  bool ReadSession(const std::vector<std::string>& path, std::size_t limit, std::size_t deadlineMs,
      std::vector<std::uint8_t>& output, std::size_t& firstFrameBytes, std::string& stamp) const;
  bool Verify(const std::vector<std::string>& path, const std::string& stamp) const;
  bool ChildAbsent(const std::string& name) const;
  bool StampDirectory(std::string& stamp) const;

 private:
  DirectHome(int fd, std::vector<std::string> absolutePath);
  bool StillBound() const;

  int fd_;
  std::vector<std::string> absolutePath_;
};

bool StampDirectGrantedDirectory(const std::string& path, std::string& stamp);

// True only for sessions/<project>/<name>/session.v4.jsonl[.zstd].
bool IsDirectSessionSource(const std::vector<std::string>& path);

bool ReadDirectFileAt(int root, const std::vector<std::string>& path, std::size_t limit,
    std::vector<std::uint8_t>& output, DirectFileIdentity& identity);
bool VerifyDirectFileAt(int root, const std::vector<std::string>& path,
    const DirectFileIdentity& identity);
