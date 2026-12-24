#include "DirectFileAt.h"
#include "DirectDurableZstd.h"
#include "DirectPosix.h"

#include <algorithm>
#include <cerrno>
#include <chrono>
#include <dirent.h>
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#include <utility>

namespace {
using namespace dsh::posix;

enum class Expected { Any, File, Directory };

// Bound the time between read syscalls so one lease cannot occupy a worker
// forever. Reads without an explicit deadline keep the original single read().
constexpr std::size_t kReadChunkBytes = 64 * 1024;

bool SessionSource(const std::vector<std::string>& path) {
  if (path.size() != 4 || path[0] != "sessions") return false;
  const std::string& leaf = path[3];
  return leaf == "session.v4.jsonl" || leaf == "session.v4.jsonl.zstd";
}

bool ZstdSessionSource(const std::vector<std::string>& path) {
  return SessionSource(path) && path[3] == "session.v4.jsonl.zstd";
}

struct OpenedPath {
  Descriptor fd;
  std::vector<DirectFileIdentity> chain;
  DirectEntryKind kind = DirectEntryKind::Directory;
};

DirectFileIdentity Identify(const struct stat& stat) {
  return {
    static_cast<std::uint64_t>(stat.st_dev), static_cast<std::uint64_t>(stat.st_ino),
    static_cast<std::uint64_t>(stat.st_size), stat.st_mtim.tv_sec, stat.st_mtim.tv_nsec,
    stat.st_ctim.tv_sec, stat.st_ctim.tv_nsec,
  };
}

bool AllowedEntry(const struct stat& observed, const struct stat& root, Expected expected) {
  const bool directory = S_ISDIR(observed.st_mode) && expected != Expected::File;
  const bool file = S_ISREG(observed.st_mode) && expected != Expected::Directory;
  return (directory || file) && observed.st_size >= 0 && observed.st_dev == root.st_dev &&
      observed.st_uid == root.st_uid;
}

bool OpenAt(int rootFd, const std::vector<std::string>& path, Expected expected, OpenedPath& output) {
  if (path.size() > kDirectMaxDepth || (path.empty() && expected == Expected::File)) return false;

  struct stat root{};
  Descriptor directory(openat(rootFd, ".", kOpenDirectory));
  if (directory.Get() < 0 || fstat(directory.Get(), &root) != 0 ||
      !S_ISDIR(root.st_mode) || root.st_uid != geteuid() || root.st_size < 0) {
    return false;
  }

  output.chain.reserve(path.size() + 1);
  output.chain.push_back(Identify(root));
  for (std::size_t index = 0; index < path.size(); ++index) {
    const std::string& segment = path[index];
    const Expected kind = index + 1 == path.size() ? expected : Expected::Directory;
    struct stat before{};
    if (!ValidComponent(segment) || fstatat(directory.Get(), segment.c_str(), &before, AT_SYMLINK_NOFOLLOW) != 0 ||
        !AllowedEntry(before, root, kind)) {
      return false;
    }
    const bool isDirectory = S_ISDIR(before.st_mode);
    Descriptor opened(openat(directory.Get(), segment.c_str(), isDirectory ? kOpenDirectory : kOpenFile));
    struct stat after{};
    if (opened.Get() < 0 || fstat(opened.Get(), &after) != 0 ||
        !AllowedEntry(after, root, kind) || isDirectory != static_cast<bool>(S_ISDIR(after.st_mode)) ||
        Identify(before) != Identify(after)) {
      return false;
    }
    output.chain.push_back(Identify(after));
    output.kind = isDirectory ? DirectEntryKind::Directory : DirectEntryKind::File;
    directory = std::move(opened);
  }
  output.fd = std::move(directory);
  return true;
}

bool StillAt(int root, const std::vector<std::string>& path, const OpenedPath& opened) {
  struct stat fdStat{};
  OpenedPath reopened;
  return fstat(opened.fd.Get(), &fdStat) == 0 && Identify(fdStat) == opened.chain.back() &&
      OpenAt(root, path, Expected::Any, reopened) && opened.kind == reopened.kind &&
      opened.chain == reopened.chain;
}

std::string Stamp(const OpenedPath& opened) {
  std::string stamp = opened.kind == DirectEntryKind::Directory ? "v1:d" : "v1:f";
  auto append = [&stamp](auto number) {
    stamp.push_back(':');
    stamp.append(std::to_string(number));
  };
  for (const auto& identity : opened.chain) {
    append(identity.device);
    append(identity.inode);
    append(identity.size);
    append(identity.mtimeSeconds);
    append(identity.mtimeNanos);
    append(identity.ctimeSeconds);
    append(identity.ctimeNanos);
  }
  return stamp;
}

bool ReadFile(int root, const std::vector<std::string>& path, std::size_t limit, bool prefix,
    std::vector<std::uint8_t>& data, OpenedPath& opened, std::size_t cap = kDirectMaxBytes,
    std::size_t deadlineMs = 0) {
  if (limit > cap || !OpenAt(root, path, Expected::File, opened)) return false;
  const auto size = opened.chain.back().size;
  if (!prefix && size > limit) return false;
  data.resize(static_cast<std::size_t>(std::min<std::uint64_t>(size, limit)));
  const auto started = std::chrono::steady_clock::now();
  // Everything the historical 8 MiB path could read keeps its single read(2).
  // Only the newly enabled span above kDirectMaxBytes is split into deadline
  // checkpoints, so ordinary sessions retain their existing syscall pattern.
  const bool bounded = deadlineMs != 0 && data.size() > kDirectMaxBytes;
  std::size_t done = 0;
  while (done < data.size()) {
    if (bounded) {
      const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
          std::chrono::steady_clock::now() - started).count();
      if (elapsed > static_cast<long long>(deadlineMs)) return false;
    }
    const std::size_t want = bounded ? std::min<std::size_t>(kReadChunkBytes, data.size() - done)
        : data.size() - done;
    const ssize_t amount = read(opened.fd.Get(), data.data() + done, want);
    if (amount < 0 && errno == EINTR) continue;
    if (amount <= 0) return false;
    done += static_cast<std::size_t>(amount);
  }
  return StillAt(root, path, opened);
}

bool ListDirectory(const OpenedPath& opened, std::size_t limit, std::vector<DirectEntry>& output) {
  Descriptor offset(openat(opened.fd.Get(), ".", kListDirectory));
  if (offset.Get() < 0) return false;
  DIR* stream = fdopendir(offset.Get());
  if (stream == nullptr) return false;
  offset.Release();
  const auto closeDirectory = [](DIR* directory) { closedir(directory); };
  const std::unique_ptr<DIR, decltype(closeDirectory)> entries(stream, closeDirectory);

  struct stat directory{};
  if (fstat(dirfd(entries.get()), &directory) != 0 ||
      Identify(directory) != opened.chain.back()) return false;

  for (;;) {
    errno = 0;
    const dirent* entry = readdir(entries.get());
    if (entry == nullptr) return errno == 0;
    std::string name(entry->d_name);
    if (name == "." || name == "..") continue;
    struct stat observed{};
    if (output.size() == limit || !ValidComponent(name) ||
        fstatat(dirfd(entries.get()), name.c_str(), &observed, AT_SYMLINK_NOFOLLOW) != 0 ||
        !AllowedEntry(observed, directory, Expected::Any)) {
      return false;
    }
    output.push_back({std::move(name),
        S_ISDIR(observed.st_mode) ? DirectEntryKind::Directory : DirectEntryKind::File});
  }
}
}

DirectHome::DirectHome(int fd, std::vector<std::string> absolutePath)
    : fd_(fd), absolutePath_(std::move(absolutePath)) {}

DirectHome::~DirectHome() { close(fd_); }

std::unique_ptr<DirectHome> DirectHome::Open(const std::string& path) {
  std::vector<std::string> absolute;
  if (!SplitAbsolute(path, absolute)) return {};
  Descriptor anchored = OpenAbsoluteDirectory(absolute);
  struct stat observed{};
  if (anchored.Get() < 0 || fstat(anchored.Get(), &observed) != 0 ||
      !S_ISDIR(observed.st_mode) || observed.st_uid != geteuid()) return {};
  auto home = std::unique_ptr<DirectHome>(new DirectHome(anchored.Get(), std::move(absolute)));
  anchored.Release();
  if (!home->StillBound()) return {};
  return home;
}

bool DirectHome::StillBound() const {
  const Descriptor current = OpenAbsoluteDirectory(absolutePath_);
  struct stat anchored{};
  struct stat observed{};
  return current.Get() >= 0 && fstat(fd_, &anchored) == 0 && fstat(current.Get(), &observed) == 0 &&
      anchored.st_uid == geteuid() && observed.st_uid == anchored.st_uid &&
      observed.st_dev == anchored.st_dev && observed.st_ino == anchored.st_ino;
}

bool DirectHome::List(const std::vector<std::string>& path, std::size_t limit,
    std::vector<DirectEntry>& output, std::string& stamp) const {
  OpenedPath opened;
  std::vector<DirectEntry> entries;
  if (limit == 0 || limit > kDirectMaxEntries || !StillBound() ||
      !OpenAt(fd_, path, Expected::Directory, opened) ||
      !ListDirectory(opened, limit, entries) || !StillAt(fd_, path, opened) || !StillBound()) {
    return false;
  }
  std::sort(entries.begin(), entries.end(), [](const DirectEntry& left, const DirectEntry& right) {
    return left.name < right.name;
  });
  stamp = Stamp(opened);
  output.swap(entries);
  return true;
}

bool DirectHome::ProbeSessionDirectory(const std::string& project, const std::string& name,
    bool& present, std::string& stamp) const {
  if (!ValidComponent(project) || !ValidComponent(name) || !StillBound()) return false;
  const std::vector<std::string> parent{"sessions", project};
  OpenedPath opened;
  struct stat directory{};
  if (!OpenAt(fd_, parent, Expected::Directory, opened) ||
      fstat(opened.fd.Get(), &directory) != 0 || Identify(directory) != opened.chain.back()) return false;

  struct stat child{};
  const int result = fstatat(opened.fd.Get(), name.c_str(), &child, AT_SYMLINK_NOFOLLOW);
  if (result == 0) {
    if (!AllowedEntry(child, directory, Expected::Directory)) return false;
  } else if (errno != ENOENT) {
    return false;
  }
  if (!StillAt(fd_, parent, opened) || !StillBound()) return false;

  stamp = Stamp(opened);
  present = result == 0;
  return true;
}

bool DirectHome::Read(const std::vector<std::string>& path, std::size_t limit, bool prefix,
    std::vector<std::uint8_t>& output, std::string& stamp) const {
  OpenedPath opened;
  std::vector<std::uint8_t> data;
  if (limit == 0 || !StillBound() || !ReadFile(fd_, path, limit, prefix, data, opened) ||
      !StillBound()) return false;
  stamp = Stamp(opened);
  output.swap(data);
  return true;
}

bool DirectHome::ReadSession(const std::vector<std::string>& path, std::size_t limit,
    std::size_t deadlineMs, std::vector<std::uint8_t>& output, std::size_t& firstFrameBytes,
    std::string& stamp) const {
  if (!IsDirectSessionSource(path) || limit == 0 || limit > kDirectMaxSessionBytes ||
      deadlineMs > kDirectMaxReadDeadlineMs) return false;
  OpenedPath opened;
  std::vector<std::uint8_t> stored;
  const auto started = std::chrono::steady_clock::now();
  if (!StillBound() ||
      !ReadFile(fd_, path, limit, false, stored, opened, kDirectMaxSessionBytes, deadlineMs) ||
      !StillBound()) return false;
  firstFrameBytes = 0;
  if (ZstdSessionSource(path)) {
    std::size_t remaining = 0;
    if (deadlineMs != 0) {
      const auto elapsed = std::chrono::duration_cast<std::chrono::milliseconds>(
          std::chrono::steady_clock::now() - started).count();
      if (elapsed >= static_cast<long long>(deadlineMs)) return false;
      remaining = deadlineMs - static_cast<std::size_t>(elapsed);
    }
    std::vector<std::uint8_t> decoded;
    std::size_t frame = 0;
    if (DecodeDurableZstd(stored.data(), stored.size(), limit, decoded, &frame, remaining) !=
        DirectDecodeStatus::Ok) return false;
    std::vector<std::uint8_t>().swap(stored);
    firstFrameBytes = frame;
    output.swap(decoded);
  } else {
    output.swap(stored);
  }
  // The file must still be the one we opened after decode; the returned stamp
  // is then rechecked by ArkTS verify() alongside every earlier prefix witness.
  if (!StillAt(fd_, path, opened) || !StillBound()) return false;
  stamp = Stamp(opened);
  return true;
}

bool DirectHome::Verify(const std::vector<std::string>& path, const std::string& stamp) const {
  OpenedPath opened;
  return !stamp.empty() && stamp.size() <= kDirectMaxStamp && StillBound() &&
      OpenAt(fd_, path, Expected::Any, opened) && Stamp(opened) == stamp &&
      StillAt(fd_, path, opened) && StillBound();
}

bool DirectHome::ChildAbsent(const std::string& name) const {
  OpenedPath root;
  if (!ValidComponent(name) || !StillBound() || !OpenAt(fd_, {}, Expected::Directory, root)) {
    return false;
  }
  struct stat entry{};
  return fstatat(root.fd.Get(), name.c_str(), &entry, AT_SYMLINK_NOFOLLOW) < 0 && errno == ENOENT &&
      StillAt(fd_, {}, root) && StillBound();
}

bool DirectHome::StampDirectory(std::string& stamp) const {
  OpenedPath root;
  if (!StillBound() || !OpenAt(fd_, {}, Expected::Directory, root) ||
      !StillAt(fd_, {}, root) || !StillBound()) return false;
  stamp = Stamp(root);
  return true;
}

bool VerifyDirectFileAt(int root, const std::vector<std::string>& path, const DirectFileIdentity& identity) {
  OpenedPath file;
  return OpenAt(root, path, Expected::File, file) && file.chain.back() == identity &&
      StillAt(root, path, file);
}

bool StampDirectGrantedDirectory(const std::string& path, std::string& stamp) {
  std::vector<std::string> segments;
  if (!SplitAbsolute(path, segments)) return false;
  const Descriptor named = OpenAbsoluteDirectory(segments);
  if (named.Get() < 0) return false;
  // A read-only directory open checks the process grant before using fstat.
  const Descriptor readable(openat(named.Get(), ".", kListDirectory));
  if (readable.Get() < 0) return false;
  struct stat first{}, latest{};
  if (fstat(readable.Get(), &first) != 0 || !S_ISDIR(first.st_mode) || first.st_size < 0) return false;
  const Descriptor rebound = OpenAbsoluteDirectory(segments);
  if (rebound.Get() < 0 || fstat(rebound.Get(), &latest) != 0 || !S_ISDIR(latest.st_mode) ||
      latest.st_size < 0 || Identify(first) != Identify(latest)) return false;
  OpenedPath directory;
  directory.chain.push_back(Identify(latest));
  stamp = Stamp(directory);
  return true;
}

bool ReadDirectFileAt(int root, const std::vector<std::string>& path, std::size_t limit,
    std::vector<std::uint8_t>& output, DirectFileIdentity& identity) {
  OpenedPath file;
  std::vector<std::uint8_t> data;
  if (!ReadFile(root, path, std::min(limit, kDirectMaxBytes), false, data, file)) return false;
  identity = file.chain.back();
  output.swap(data);
  return true;
}

bool IsDirectSessionSource(const std::vector<std::string>& path) { return SessionSource(path); }
