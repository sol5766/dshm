#include "DirectBindingReceipt.h"
#include "DshAuthority.h"
#include "DirectPosix.h"
#include "WorkspaceSha256.h"

#include <algorithm>
#include <array>
#include <cerrno>
#include <string_view>
#include <sys/file.h>
#include <sys/stat.h>

namespace {
using namespace dsh::posix;
using dsh::workspace::Sha256;

constexpr char kReceiptName[] = ".dshm-storage-binding-v1.json";
constexpr std::string_view kBoundPrefix = "{\"version\":1,\"state\":\"bound\",";
constexpr std::string_view kStampPrefix = "dshbr1:";

struct DirectoryIdentity {
  dev_t device{};
  ino_t inode{};
  uid_t owner{};

  bool operator==(const DirectoryIdentity&) const = default;
};

using Medium = std::array<DirectoryIdentity, 4>;

DirectoryIdentity Identity(const struct stat& value) {
  return {value.st_dev, value.st_ino, value.st_uid};
}

std::string DirectoryKey(const DirectoryIdentity& value) {
  return std::to_string(value.device) + ":" + std::to_string(value.inode) + ":" +
      std::to_string(value.owner);
}

bool DirectoryInfo(int fd, DirectoryIdentity& output) {
  struct stat info{};
  if (fd < 0 || fstat(fd, &info) != 0 || !S_ISDIR(info.st_mode)) return false;
  output = Identity(info);
  return true;
}

bool OwnedDirectory(int fd, const DirectoryIdentity* base, DirectoryIdentity& identity) {
  return DirectoryInfo(fd, identity) && identity.owner == geteuid() &&
      (base == nullptr || (identity.device == base->device && identity.owner == base->owner));
}

bool OwnedRegular(const struct stat& value, const DirectoryIdentity& base) {
  return S_ISREG(value.st_mode) && value.st_dev == base.device && value.st_uid == base.owner &&
      value.st_nlink == 1;
}

bool SameFile(const struct stat& left, const struct stat& right) {
  return Identity(left) == Identity(right) && left.st_mode == right.st_mode &&
      left.st_size == right.st_size && left.st_nlink == right.st_nlink &&
      left.st_mtim.tv_sec == right.st_mtim.tv_sec && left.st_mtim.tv_nsec == right.st_mtim.tv_nsec &&
      left.st_ctim.tv_sec == right.st_ctim.tv_sec && left.st_ctim.tv_nsec == right.st_ctim.tv_nsec;
}

bool ResolveBase(const std::string& home, std::vector<std::string>& path) {
  if (!SplitAbsolute(home, path) || path.size() < 2 || path.back() != "home" ||
      path[path.size() - 2] != "dsh") return false;
  path.pop_back();
  return true;
}

Descriptor OpenBase(const std::vector<std::string>& path) {
  const Descriptor anchored = OpenAbsoluteDirectory(path);
  DirectoryIdentity expected;
  DirectoryIdentity observed;
  if (!OwnedDirectory(anchored.Get(), nullptr, expected)) return Descriptor();
  Descriptor base(openat(anchored.Get(), ".", kListDirectory));
  if (!OwnedDirectory(base.Get(), nullptr, observed) || observed != expected) return Descriptor();
  return base;
}

bool LockShared(int fd) {
  int result = 0;
  do {
    result = flock(fd, LOCK_SH | LOCK_NB);
  } while (result != 0 && errno == EINTR);
  return result == 0;
}

bool ReadMedium(int base, Medium& result) {
  if (!OwnedDirectory(base, nullptr, result[0])) return false;
  const Descriptor home(openat(base, "home", kOpenDirectory));
  if (!OwnedDirectory(home.Get(), &result[0], result[1])) return false;
  const Descriptor storages(openat(home.Get(), "storages", kOpenDirectory));
  const Descriptor sessions(openat(home.Get(), "sessions", kOpenDirectory));
  struct stat workspace{};
  return OwnedDirectory(storages.Get(), &result[0], result[2]) &&
      OwnedDirectory(sessions.Get(), &result[0], result[3]) &&
      fstatat(storages.Get(), "workspace.json", &workspace, AT_SYMLINK_NOFOLLOW) == 0 &&
      OwnedRegular(workspace, result[0]);
}

bool ReadReceipt(int base, const DirectoryIdentity& owner, std::string& text, struct stat& observed) {
  struct stat named{};
  if (fstatat(base, kReceiptName, &named, AT_SYMLINK_NOFOLLOW) != 0 ||
      !OwnedRegular(named, owner) || (named.st_mode & 07777) != 0600 ||
      named.st_size <= 0 || static_cast<std::uint64_t>(named.st_size) > kDirectBindingReceiptBytes) return false;
  const Descriptor file(openat(base, kReceiptName, kOpenFile));
  if (file.Get() < 0 || fstat(file.Get(), &observed) != 0 || !SameFile(named, observed)) return false;

  text.resize(static_cast<std::size_t>(observed.st_size));
  std::size_t done = 0;
  while (done < text.size()) {
    const ssize_t count = read(file.Get(), text.data() + done, text.size() - done);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return false;
    done += static_cast<std::size_t>(count);
  }
  struct stat after{};
  return fstat(file.Get(), &after) == 0 && SameFile(observed, after) &&
      fstatat(base, kReceiptName, &named, AT_SYMLINK_NOFOLLOW) == 0 && SameFile(named, after) &&
      text.starts_with(kBoundPrefix) && text.back() == '\n' && text.find('\0') == std::string::npos &&
      ValidUtf8(text);
}

bool Current(const std::vector<std::string>& path, const Medium& expected, const struct stat& receipt) {
  const Descriptor current = OpenBase(path);
  Medium actual;
  struct stat named{};
  return current.Get() >= 0 && ReadMedium(current.Get(), actual) && expected == actual &&
      fstatat(current.Get(), kReceiptName, &named, AT_SYMLINK_NOFOLLOW) == 0 && SameFile(named, receipt);
}

std::string ReceiptStamp(const Medium& layout, const struct stat& file, const std::string& text) {
  std::string input = "dsh-binding-file-v1\n";
  for (const auto& item : layout) input += DirectoryKey(item) + "\n";
  input += DirectoryKey(Identity(file)) + "\n";
  const auto append = [&input](auto value) { input += std::to_string(value) + "\n"; };
  append(file.st_mode);
  append(file.st_nlink);
  append(file.st_size);
  append(file.st_mtim.tv_sec);
  append(file.st_mtim.tv_nsec);
  append(file.st_ctim.tv_sec);
  append(file.st_ctim.tv_nsec);
  input += text;
  return std::string(kStampPrefix) + Sha256(input);
}

bool ValidStamp(const std::string& stamp) {
  if (stamp.size() != kDirectBindingStampBytes || !stamp.starts_with(kStampPrefix)) return false;
  return std::all_of(stamp.begin() + kStampPrefix.size(), stamp.end(), [](char ch) {
    return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f');
  });
}

Descriptor Capture(const std::string& home, DirectBindingReceiptData& output) {
  std::vector<std::string> path;
  if (!ResolveBase(home, path)) return Descriptor();
  Descriptor base = OpenBase(path);
  if (base.Get() < 0 || !LockShared(base.Get())) return Descriptor();

  struct stat disabled{};
  if (fstatat(base.Get(), DSH_AUTHORITY_DISABLED_FILE, &disabled, AT_SYMLINK_NOFOLLOW) == 0 ||
      errno != ENOENT) return Descriptor();

  Medium scope;
  struct stat file{};
  std::string text;
  if (!ReadMedium(base.Get(), scope) || !ReadReceipt(base.Get(), scope[0], text, file) ||
      !Current(path, scope, file)) return Descriptor();
  const std::string stamp = ReceiptStamp(scope, file, text);
  output = {std::move(text), stamp, DirectoryKey(scope[0]), DirectoryKey(scope[1]),
      DirectoryKey(scope[2]), DirectoryKey(scope[3])};
  return base;
}
}

DirectBindingReadLease::DirectBindingReadLease(int directory) : directory_(directory) {}

DirectBindingReadLease::~DirectBindingReadLease() { close(directory_); }

bool ReadDirectBindingReceipt(const std::string& home, DirectBindingReceiptData& output) {
  return Capture(home, output).Get() >= 0;
}

std::unique_ptr<DirectBindingReadLease> TryAcquireDirectBindingRead(
    const std::string& home, const std::string& stamp) {
  if (!ValidStamp(stamp)) return {};
  DirectBindingReceiptData current;
  Descriptor held = Capture(home, current);
  if (held.Get() < 0 || current.stamp != stamp) return {};
  auto result = std::unique_ptr<DirectBindingReadLease>(new DirectBindingReadLease(held.Get()));
  held.Release();
  return result;
}

bool ReadStorageBindingWorkingDirectory(std::string& output) {
  std::array<char, kMaxAbsolutePath + 1> path{};
  if (getcwd(path.data(), path.size()) == nullptr) return false;
  const std::string current(path.data());
  std::vector<std::string> parts;
  if (current != "/" && !SplitAbsolute(current, parts)) return false;
  output = current;
  return true;
}

bool StampStorageBindingConfigDirectory(const std::string& path, std::string& output) {
  std::vector<std::string> parts;
  if (path != "/" && !SplitAbsolute(path, parts)) return false;
  const Descriptor directory = OpenAbsoluteDirectory(parts);
  DirectoryIdentity before;
  if (!DirectoryInfo(directory.Get(), before)) return false;
  const Descriptor current = OpenAbsoluteDirectory(parts);
  DirectoryIdentity after;
  if (!DirectoryInfo(current.Get(), after) || before != after) return false;
  output = DirectoryKey(before);
  return true;
}

namespace {
enum class ConfigState { Unavailable, Absent, Present };

struct ConfigLocation {
  std::vector<std::string> parents;
  std::string leaf;
};

struct ConfigParent {
  ConfigState state = ConfigState::Unavailable;
  Descriptor fd;
};

bool ConfigLocationFor(const std::string& path, bool document, ConfigLocation& result) {
  if (document && (path == "/.env" || path == "/")) return false;
  if (path == "/") {
    result.leaf = ".";
    return true;
  }
  if (!SplitAbsolute(path, result.parents)) return false;
  result.leaf = std::move(result.parents.back());
  result.parents.pop_back();
  return true;
}

ConfigParent OpenConfigParent(const ConfigLocation& location) {
  Descriptor owner(open("/", kOpenDirectory));
  if (owner.Get() < 0) return {ConfigState::Unavailable, Descriptor()};
  for (const auto& component : location.parents) {
    const int next = openat(owner.Get(), component.c_str(), kOpenDirectory);
    if (next < 0) {
      return {errno == ENOENT ? ConfigState::Absent : ConfigState::Unavailable, Descriptor()};
    }
    owner = Descriptor(next);
  }
  return {ConfigState::Present, std::move(owner)};
}

bool ConfigDocument(const struct stat& value) {
  return S_ISREG(value.st_mode) && value.st_uid == geteuid() && value.st_nlink == 1 &&
      value.st_size >= 0 && static_cast<std::uint64_t>(value.st_size) <= kStorageBindingConfigBytes;
}

std::string Nanoseconds(const timespec& time) {
  const auto total = static_cast<__int128>(time.tv_sec) * 1000000000 + time.tv_nsec;
  auto magnitude = total < 0 ? -total : total;
  std::string ascii;
  do {
    ascii.push_back(static_cast<char>('0' + magnitude % 10));
    magnitude /= 10;
  } while (magnitude != 0);
  if (total < 0) ascii.push_back('-');
  std::reverse(ascii.begin(), ascii.end());
  return ascii;
}

std::string ConfigIdentity(const struct stat& file) {
  return std::to_string(file.st_dev) + ":" + std::to_string(file.st_ino) + ":" +
      std::to_string(file.st_mode) + ":" + std::to_string(file.st_nlink) + ":" +
      std::to_string(file.st_size) + ":" + Nanoseconds(file.st_mtim) + ":" +
      Nanoseconds(file.st_ctim);
}

ConfigState NamedConfig(const ConfigLocation& location, bool document, struct stat& observed,
    Descriptor* parent = nullptr) {
  auto anchor = OpenConfigParent(location);
  if (anchor.state != ConfigState::Present) return anchor.state;
  if (fstatat(anchor.fd.Get(), location.leaf.c_str(), &observed, AT_SYMLINK_NOFOLLOW) != 0) {
    return errno == ENOENT ? ConfigState::Absent : ConfigState::Unavailable;
  }
  if (document && !ConfigDocument(observed)) return ConfigState::Unavailable;
  if (parent != nullptr) *parent = std::move(anchor.fd);
  return ConfigState::Present;
}

Descriptor OpenConfigDocument(const ConfigLocation& path, const std::string& expected,
    std::size_t maximum, struct stat& snapshot) {
  Descriptor parent;
  struct stat observed{};
  if (NamedConfig(path, true, observed, &parent) != ConfigState::Present ||
      static_cast<std::uint64_t>(observed.st_size) > maximum ||
      ConfigIdentity(observed) != expected) return Descriptor();
  Descriptor fd(openat(parent.Get(), path.leaf.c_str(), kOpenFile));
  if (fd.Get() < 0 || fstat(fd.Get(), &snapshot) != 0 || !SameFile(snapshot, observed)) return Descriptor();
  return fd;
}

bool ReadConfigBytes(int fd, std::uint8_t* data, std::size_t size, std::size_t offset = 0) {
  std::size_t done = 0;
  while (done < size) {
    const ssize_t result = pread(fd, data + done, size - done, static_cast<off_t>(offset + done));
    if (result < 0 && errno == EINTR) continue;
    if (result <= 0) return false;
    done += static_cast<std::size_t>(result);
  }
  return true;
}

bool ConfigMatches(int fd, const std::vector<std::uint8_t>& expected) {
  std::array<std::uint8_t, 4096> buffer{};
  for (std::size_t offset = 0; offset < expected.size(); offset += buffer.size()) {
    const std::size_t bytes = std::min(buffer.size(), expected.size() - offset);
    if (!ReadConfigBytes(fd, buffer.data(), bytes, offset) ||
        !std::equal(buffer.data(), buffer.data() + bytes, expected.data() + offset)) return false;
  }
  return true;
}
}

bool InspectStorageBindingConfigPath(const std::string& path, bool document,
    StorageBindingConfigPathData& output) {
  ConfigLocation location;
  if (!ConfigLocationFor(path, document, location)) return false;
  struct stat first{};
  struct stat last{};
  const auto state = NamedConfig(location, document, first);
  if (state == ConfigState::Unavailable || NamedConfig(location, document, last) != state) return false;
  if (state == ConfigState::Absent) {
    output = {"absent", "", 0};
    return true;
  }
  if (document && !SameFile(first, last)) return false;
  output = {"present", document ? ConfigIdentity(first) : std::string(),
      document ? static_cast<std::uint32_t>(first.st_size) : 0};
  return true;
}

bool ReadStorageBindingConfigDocument(const std::string& path, const std::string& expected,
    std::size_t maximum, std::vector<std::uint8_t>& output) {
  ConfigLocation location;
  if (expected.empty() || expected.size() > kStorageBindingConfigIdentityBytes ||
      maximum == 0 || maximum > kStorageBindingConfigBytes ||
      !ConfigLocationFor(path, true, location)) return false;
  struct stat snapshot{};
  const Descriptor first = OpenConfigDocument(location, expected, maximum, snapshot);
  if (first.Get() < 0) return false;
  std::vector<std::uint8_t> data(static_cast<std::size_t>(snapshot.st_size));
  if (!ReadConfigBytes(first.Get(), data.data(), data.size())) return false;

  struct stat second{};
  const Descriptor reopened = OpenConfigDocument(location, expected, maximum, second);
  if (reopened.Get() < 0 || !SameFile(snapshot, second) || !ConfigMatches(reopened.Get(), data)) return false;

  struct stat live{};
  struct stat actual{};
  struct stat named{};
  if (fstat(first.Get(), &live) != 0 || !SameFile(live, snapshot) ||
      fstat(reopened.Get(), &actual) != 0 || !SameFile(actual, snapshot) ||
      NamedConfig(location, true, named) != ConfigState::Present || !SameFile(named, snapshot)) return false;
  output.swap(data);
  return true;
}
