#include "DshAuthority.h"
#include "DirectPosix.h"

#include <array>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <dirent.h>
#include <limits>
#include <map>
#include <memory>
#include <mutex>
#include <string_view>
#include <sys/file.h>
#include <sys/random.h>
#include <sys/stat.h>

namespace {
using namespace dsh::posix;

constexpr char kControl[] = ".dshm-home-authority-v1";
constexpr char kGate[] = "admission.lock";
constexpr char kEpoch[] = "generation";
constexpr char kLegacyBindingReceipt[] = ".dshm-storage-binding-v1.json";
constexpr std::size_t kLegacyReceiptLimit = 2048;
constexpr std::size_t kTokenBytes = 16;
constexpr std::size_t kEpochBytes = 2 * kTokenBytes + 1;
constexpr std::size_t kBindingBytes = 8 + 4 * 3 * sizeof(std::uint64_t);
using BindingRecord = std::array<char, kBindingBytes>;
constexpr std::size_t kLeaseLimit = 64;
constexpr int kCreate = O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW | O_CLOEXEC;

struct Identity {
  dev_t device{};
  ino_t inode{};
  uid_t owner{};

  bool operator==(const Identity&) const = default;
};

Identity Identify(const struct stat& value) {
  return {value.st_dev, value.st_ino, value.st_uid};
}

bool Regular(const struct stat& value, dev_t device, std::size_t bytes) {
  return S_ISREG(value.st_mode) && (value.st_mode & 07777) == 0600 && value.st_nlink == 1 &&
      value.st_uid == geteuid() && value.st_dev == device && value.st_size >= 0 &&
      static_cast<std::uint64_t>(value.st_size) == bytes;
}

bool SameFile(const struct stat& left, const struct stat& right) {
  return Identify(left) == Identify(right) && left.st_mode == right.st_mode &&
      left.st_size == right.st_size && left.st_nlink == right.st_nlink &&
      left.st_mtim.tv_sec == right.st_mtim.tv_sec && left.st_mtim.tv_nsec == right.st_mtim.tv_nsec &&
      left.st_ctim.tv_sec == right.st_ctim.tv_sec && left.st_ctim.tv_nsec == right.st_ctim.tv_nsec;
}

struct Binding {
  std::vector<std::string> basePath;
  Descriptor base;
  Descriptor home;
  Descriptor publication;
  Descriptor control;
  Descriptor gate;
  std::array<Identity, 4> identities{};
};

bool ScopePath(const char* home, std::vector<std::string>& basePath) {
  if (home == nullptr) return false;
  const std::size_t size = strnlen(home, kMaxAbsolutePath + 1);
  if (size > kMaxAbsolutePath || !SplitAbsolute(std::string(home, size), basePath) ||
      basePath.size() < 2 || basePath.back() != "home") return false;
  basePath.pop_back();
  return true;
}

bool OpenBase(Binding& binding) {
  binding.base = OpenAbsoluteDirectory(binding.basePath);
  struct stat base{};
  if (binding.base.Get() < 0 || fstat(binding.base.Get(), &base) != 0 ||
      !S_ISDIR(base.st_mode) || base.st_uid != geteuid()) return false;
  binding.home = Descriptor(openat(binding.base.Get(), "home", kOpenDirectory));
  struct stat home{};
  if (binding.home.Get() < 0 || fstat(binding.home.Get(), &home) != 0 ||
      !S_ISDIR(home.st_mode) || home.st_uid != base.st_uid || home.st_dev != base.st_dev) return false;
  binding.identities[0] = Identify(base);
  binding.identities[1] = Identify(home);
  return true;
}

Descriptor OwnedFile(int parent, const char* name, dev_t device, std::size_t size, struct stat& status) {
  struct stat before{};
  if (fstatat(parent, name, &before, AT_SYMLINK_NOFOLLOW) != 0 || !Regular(before, device, size)) {
    return Descriptor();
  }
  Descriptor fd(openat(parent, name, kOpenFile));
  if (fd.Get() < 0 || fstat(fd.Get(), &status) != 0 || !SameFile(before, status)) return Descriptor();
  return fd;
}

bool ReadExact(int fd, char* data, std::size_t size) {
  std::size_t done = 0;
  while (done < size) {
    const ssize_t count = pread(fd, data + done, size - done, static_cast<off_t>(done));
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return false;
    done += static_cast<std::size_t>(count);
  }
  return true;
}

BindingRecord EncodeBinding(const Binding& binding) {
  BindingRecord record{'D', 'S', 'H', 'A', 'B', '1', '\r', '\n'};
  std::size_t index = 8;
  const auto push = [&record, &index](std::uint64_t value) {
    for (std::size_t byte = 0; byte < sizeof(value); ++byte) {
      record[index++] = static_cast<char>((value >> (8 * byte)) & 0xff);
    }
  };
  for (const auto& id : binding.identities) {
    push(id.device);
    push(id.inode);
    push(id.owner);
  }
  return record;
}

bool OpenControl(Binding& binding) {
  binding.control = Descriptor(openat(binding.base.Get(), kControl, kListDirectory));
  struct stat control{};
  if (binding.control.Get() < 0 || fstat(binding.control.Get(), &control) != 0 ||
      !S_ISDIR(control.st_mode) || (control.st_mode & 07777) != 0700 ||
      control.st_uid != binding.identities[0].owner ||
      control.st_dev != binding.identities[0].device) return false;
  struct stat gate{};
  binding.gate = OwnedFile(binding.control.Get(), kGate, control.st_dev, kBindingBytes, gate);
  if (binding.gate.Get() < 0) return false;
  binding.identities[2] = Identify(control);
  binding.identities[3] = Identify(gate);
  BindingRecord persisted{};
  struct stat after{};
  return ReadExact(binding.gate.Get(), persisted.data(), persisted.size()) &&
      fstat(binding.gate.Get(), &after) == 0 && SameFile(gate, after) &&
      persisted == EncodeBinding(binding);
}

bool BaseCurrent(const Binding& binding) {
  Binding current;
  current.basePath = binding.basePath;
  return OpenBase(current) && current.identities[0] == binding.identities[0] &&
      current.identities[1] == binding.identities[1];
}

bool StillBound(const Binding& binding) {
  struct stat owned{};
  if (fstat(binding.gate.Get(), &owned) != 0 || !Regular(owned, binding.identities[0].device, kBindingBytes) ||
      Identify(owned) != binding.identities.back()) return false;
  Binding current;
  current.basePath = binding.basePath;
  return OpenBase(current) && OpenControl(current) && binding.identities == current.identities;
}

int Lock(int fd, int mode) {
  int result = 0;
  do {
    result = flock(fd, mode | LOCK_NB);
  } while (result != 0 && errno == EINTR);
  if (result == 0) return DSH_AUTHORITY_OK;
  return errno == EWOULDBLOCK || errno == EAGAIN ? DSH_AUTHORITY_BUSY : DSH_AUTHORITY_UNAVAILABLE;
}

bool ValidEpoch(std::string_view value) {
  if (value.size() != kEpochBytes || value.back() != '\n') return false;
  for (const char character : value.substr(0, value.size() - 1)) {
    if ((character < '0' || character > '9') && (character < 'a' || character > 'f')) return false;
  }
  return true;
}

std::string ReadEpoch(const Binding& binding) {
  struct stat before{};
  const int parent = binding.control.Get();
  const Descriptor fd = OwnedFile(parent, kEpoch, binding.identities[0].device, kEpochBytes, before);
  if (fd.Get() < 0) return {};
  std::string epoch(kEpochBytes, '\0');
  if (!ReadExact(fd.Get(), epoch.data(), epoch.size())) return {};
  struct stat after{};
  struct stat named{};
  return fstat(fd.Get(), &after) == 0 && fstatat(parent, kEpoch, &named, AT_SYMLINK_NOFOLLOW) == 0 &&
      SameFile(before, after) && SameFile(after, named) && ValidEpoch(epoch) ? epoch : std::string();
}

bool Quiet(const Binding& binding) {
  Descriptor fd(openat(binding.control.Get(), ".", kListDirectory));
  if (fd.Get() < 0) return false;
  DIR* stream = fdopendir(fd.Get());
  if (stream == nullptr) return false;
  fd.Release();
  const auto closeDirectory = [](DIR* directory) { closedir(directory); };
  const std::unique_ptr<DIR, decltype(closeDirectory)> entries(stream, closeDirectory);
  for (;;) {
    errno = 0;
    const dirent* item = readdir(entries.get());
    if (item == nullptr) return errno == 0;
    const std::string_view name(item->d_name);
    if (name != "." && name != ".." && name != kGate && name != kEpoch) return false;
  }
}

std::string Witness(const Binding& binding, const std::string& epoch) {
  std::string result = "dsha1";
  for (const auto& object : binding.identities) {
    result += ':' + std::to_string(static_cast<std::uint64_t>(object.device));
    result += ':' + std::to_string(static_cast<std::uint64_t>(object.inode));
    result += ':' + std::to_string(static_cast<std::uint64_t>(object.owner));
  }
  result.push_back(':');
  result.append(epoch, 0, epoch.size() - 1);
  return result;
}

std::string NewEpoch() {
  std::array<unsigned char, kTokenBytes> random{};
  std::size_t done = 0;
  while (done < random.size()) {
    const ssize_t count = getrandom(random.data() + done, random.size() - done, GRND_NONBLOCK);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return {};
    done += static_cast<std::size_t>(count);
  }
  constexpr char hex[] = "0123456789abcdef";
  std::string value;
  value.reserve(kEpochBytes);
  for (const auto byte : random) {
    value.push_back(hex[byte >> 4]);
    value.push_back(hex[byte & 15]);
  }
  value.push_back('\n');
  return value;
}

bool Sync(int fd) {
  int result = 0;
  do {
    result = fsync(fd);
  } while (result != 0 && errno == EINTR);
  return result == 0;
}

bool Persist(int fd, std::string_view data) {
  std::size_t done = 0;
  while (done < data.size()) {
    const ssize_t count = write(fd, data.data() + done, data.size() - done);
    if (count < 0 && errno == EINTR) continue;
    if (count <= 0) return false;
    done += static_cast<std::size_t>(count);
  }
  return Sync(fd);
}

bool CreateNew(int parent, const char* name, Descriptor& owned, struct stat& status) {
  owned = Descriptor(openat(parent, name, kCreate, 0600));
  return owned.Get() >= 0 && fstat(owned.Get(), &status) == 0 &&
      Regular(status, status.st_dev, 0);
}

bool WriteNew(int parent, const char* name, std::string_view data, Descriptor& owned) {
  struct stat status{};
  return CreateNew(parent, name, owned, status) && Persist(owned.Get(), data);
}

bool EpochSlot(const Binding& binding) {
  struct stat status{};
  return fstatat(binding.control.Get(), kEpoch, &status, AT_SYMLINK_NOFOLLOW) == 0 &&
      Regular(status, binding.identities[0].device, kEpochBytes);
}

bool WriteGate(Binding& binding, int staging, Descriptor& gate) {
  struct stat control{};
  struct stat openGate{};
  if (fstat(staging, &control) != 0 || !S_ISDIR(control.st_mode) ||
      (control.st_mode & 07777) != 0700 || control.st_uid != geteuid() ||
      control.st_dev != binding.identities[0].device ||
      !CreateNew(staging, kGate, gate, openGate)) return false;
  binding.identities[2] = Identify(control);
  binding.identities[3] = Identify(openGate);
  const BindingRecord record = EncodeBinding(binding);
  return Persist(gate.Get(), std::string_view(record.data(), record.size()));
}

bool Existing(const char* home) {
  Binding binding;
  return ScopePath(home, binding.basePath) && OpenBase(binding) && OpenControl(binding) &&
      EpochSlot(binding) && StillBound(binding);
}

bool Initialize(const char* home) {
  Binding binding;
  if (!ScopePath(home, binding.basePath) || !OpenBase(binding)) return false;
  struct stat current{};
  if (fstatat(binding.base.Get(), kControl, &current, AT_SYMLINK_NOFOLLOW) == 0) return Existing(home);
  if (errno != ENOENT) return false;

  const auto epoch = NewEpoch();
  if (epoch.empty()) return false;
  const std::string temporary = ".dshm-authority-init-" + epoch.substr(0, epoch.size() - 1);
  const Descriptor parent(openat(binding.base.Get(), ".", kListDirectory));
  if (parent.Get() < 0 || mkdirat(parent.Get(), temporary.c_str(), 0700) != 0) return false;
  const Descriptor staging(openat(parent.Get(), temporary.c_str(), kListDirectory));
  Descriptor gate;
  Descriptor generation;
  if (staging.Get() >= 0 && WriteGate(binding, staging.Get(), gate) &&
      WriteNew(staging.Get(), kEpoch, epoch, generation) && Sync(staging.Get()) && BaseCurrent(binding)) {
    if (renameat2(parent.Get(), temporary.c_str(), parent.Get(), kControl, RENAME_NOREPLACE) == 0) {
      return Sync(parent.Get()) && Existing(home);
    }
  }
  if (gate.Get() >= 0) unlinkat(staging.Get(), kGate, 0);
  if (generation.Get() >= 0) unlinkat(staging.Get(), kEpoch, 0);
  unlinkat(parent.Get(), temporary.c_str(), AT_REMOVEDIR);
  return Existing(home);
}

std::string HomeIdentity(const Binding& binding) {
  std::string result = "dshm-home-v1";
  for (std::size_t index = 0; index < 2; ++index) {
    const auto& id = binding.identities[index];
    result += ':' + std::to_string(static_cast<std::uint64_t>(id.device));
    result += ':' + std::to_string(static_cast<std::uint64_t>(id.inode));
    result += ':' + std::to_string(static_cast<std::uint64_t>(id.owner));
  }
  return result;
}

bool OpenPublicationDirectory(Binding& binding) {
  binding.publication = Descriptor(openat(binding.base.Get(), ".", kListDirectory));
  struct stat opened{};
  return binding.publication.Get() >= 0 && fstat(binding.publication.Get(), &opened) == 0 &&
      S_ISDIR(opened.st_mode) && Identify(opened) == binding.identities.front();
}

bool DirectReadMarkerAbsent(const Binding& binding) {
  struct stat named{};
  return fstatat(binding.publication.Get(), DSH_AUTHORITY_DISABLED_FILE, &named,
      AT_SYMLINK_NOFOLLOW) != 0 && errno == ENOENT;
}

bool LegacyReceiptAbsent(const Binding& binding) {
  struct stat named{};
  return fstatat(binding.publication.Get(), kLegacyBindingReceipt, &named, AT_SYMLINK_NOFOLLOW) != 0 &&
      errno == ENOENT;
}

bool RetireLegacyReceipt(const Binding& binding) {
  const int parent = binding.publication.Get();
  struct stat original{};
  if (fstatat(parent, kLegacyBindingReceipt, &original, AT_SYMLINK_NOFOLLOW) != 0) return errno == ENOENT;
  if (original.st_size <= 0 || static_cast<std::uint64_t>(original.st_size) > kLegacyReceiptLimit) return false;
  struct stat opened{};
  const auto receipt = OwnedFile(parent, kLegacyBindingReceipt, binding.identities.front().device,
      static_cast<std::size_t>(original.st_size), opened);
  struct stat current{};
  return receipt.Get() >= 0 && SameFile(original, opened) && BaseCurrent(binding) &&
      fstatat(parent, kLegacyBindingReceipt, &current, AT_SYMLINK_NOFOLLOW) == 0 &&
      SameFile(opened, current) && unlinkat(parent, kLegacyBindingReceipt, 0) == 0 &&
      Sync(parent) && LegacyReceiptAbsent(binding) && BaseCurrent(binding);
}

bool CheckReadDisableMarker(const Binding& binding, bool durable) {
  const int parent = binding.publication.Get();
  const std::string expected = HomeIdentity(binding) + '\n';
  struct stat opened{};
  const auto marker = OwnedFile(parent, DSH_AUTHORITY_DISABLED_FILE, binding.identities.front().device,
      expected.size(), opened);
  if (marker.Get() < 0) return false;
  std::string actual(expected.size(), '\0');
  struct stat after{};
  struct stat named{};
  return ReadExact(marker.Get(), actual.data(), actual.size()) && actual == expected &&
      (!durable || (Sync(marker.Get()) && Sync(parent))) &&
      fstat(marker.Get(), &after) == 0 && SameFile(opened, after) &&
      fstatat(parent, DSH_AUTHORITY_DISABLED_FILE, &named, AT_SYMLINK_NOFOLLOW) == 0 &&
      SameFile(after, named) && BaseCurrent(binding);
}

bool PersistReadDisableMarker(const Binding& binding) {
  const int parent = binding.publication.Get();
  if (!DirectReadMarkerAbsent(binding)) return CheckReadDisableMarker(binding, true);
  const auto token = NewEpoch();
  if (token.empty()) return false;
  const std::string temporary = ".dshm-authority-disable-" + token.substr(0, token.size() - 1);
  Descriptor pending;
  const bool installed = WriteNew(parent, temporary.c_str(), HomeIdentity(binding) + "\n", pending) &&
      BaseCurrent(binding) && renameat2(parent, temporary.c_str(), parent,
          DSH_AUTHORITY_DISABLED_FILE, RENAME_NOREPLACE) == 0;
  if (!installed && pending.Get() >= 0) unlinkat(parent, temporary.c_str(), 0);
  return installed && CheckReadDisableMarker(binding, true);
}

struct WorkspaceCapture;
struct Writer;
void DropWorkspaceReceipt(Writer&) noexcept;

struct Writer {
  Binding binding;
  std::string markerName;
  Descriptor marker;
  std::shared_ptr<WorkspaceCapture> workspace;

  bool Begin() {
    const int control = binding.control.Get();
    if (!StillBound(binding) || !EpochSlot(binding)) return false;
    const auto epoch = NewEpoch();
    if (epoch.empty()) return false;
    const std::string token = epoch.substr(0, epoch.size() - 1);
    markerName = "writer-" + token;
    const std::string temporary = "epoch-" + token;
    Descriptor generation;
    if (!WriteNew(control, markerName.c_str(), {}, marker) ||
        !WriteNew(control, temporary.c_str(), epoch, generation) ||
        renameat(control, temporary.c_str(), control, kEpoch) != 0) return false;
    return Sync(control) && StillBound(binding);
  }

  bool Commit() {
    struct stat owned{};
    struct stat named{};
    const int control = binding.control.Get();
    if (!StillBound(binding) || fstat(marker.Get(), &owned) != 0 ||
        fstatat(control, markerName.c_str(), &named, AT_SYMLINK_NOFOLLOW) != 0 ||
        !Regular(owned, binding.identities.front().device, 0) || !SameFile(owned, named) ||
        unlinkat(control, markerName.c_str(), 0) != 0 || !Sync(control)) return false;
    DropWorkspaceReceipt(*this);
    return true;
  }
};

template<typename Type>
class Registry {
 public:
  std::uint32_t Add(std::unique_ptr<Type>&& item) {
    const std::lock_guard lock(mutex_);
    if (items_.size() >= kLeaseLimit || next_ > std::numeric_limits<std::uint32_t>::max()) return 0;
    const auto handle = static_cast<std::uint32_t>(next_++);
    items_.emplace(handle, std::move(item));
    return handle;
  }

  template<typename Visit>
  int With(std::uint32_t handle, Visit&& run) {
    const std::lock_guard lock(mutex_);
    const auto found = items_.find(handle);
    return found == items_.end() ? DSH_AUTHORITY_UNAVAILABLE : run(*found->second);
  }

  std::unique_ptr<Type> Take(std::uint32_t handle) {
    const std::lock_guard lock(mutex_);
    auto node = items_.extract(handle);
    return node.empty() ? nullptr : std::move(node.mapped());
  }

 private:
  std::mutex mutex_;
  std::uint64_t next_ = 1;
  std::map<std::uint32_t, std::unique_ptr<Type>> items_;
};

Registry<Writer>& Writers() {
  static Registry<Writer> writers;
  return writers;
}

Registry<Binding>& UnverifiedHosts() {
  static auto* const hosts = new Registry<Binding>();
  return *hosts;
}

Registry<Binding>& Readers() {
  // Constructed on first use and retained while environment shutdown hooks run.
  static auto* const readers = new Registry<Binding>();
  return *readers;
}
}

extern "C" int dsh_authority_initialize(const char* home) {
  try {
    return Initialize(home) ? DSH_AUTHORITY_OK : DSH_AUTHORITY_UNAVAILABLE;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_writer_begin(const char* home, uint32_t* handle) {
  if (handle == nullptr) return DSH_AUTHORITY_UNAVAILABLE;
  *handle = 0;
  try {
    auto writer = std::make_unique<Writer>();
    auto& scope = writer->binding;
    if (!ScopePath(home, scope.basePath) || !OpenBase(scope) || !OpenControl(scope)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    const int admitted = Lock(scope.gate.Get(), LOCK_SH);
    if (admitted != DSH_AUTHORITY_OK) return admitted;
    if (!writer->Begin()) return DSH_AUTHORITY_UNAVAILABLE;
    *handle = Writers().Add(std::move(writer));
    if (*handle != 0) return DSH_AUTHORITY_OK;
    // An unissued transaction has not run any persistence operation.
    if (writer) writer->Commit();
    return DSH_AUTHORITY_UNAVAILABLE;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_writer_begin_without_direct_read(const char* home,
    const char* expectedHome, uint32_t* handle) {
  if (handle == nullptr) return DSH_AUTHORITY_UNAVAILABLE;
  *handle = 0;
  if (expectedHome == nullptr ||
      strnlen(expectedHome, DSH_AUTHORITY_GENERATION_CAPACITY) == DSH_AUTHORITY_GENERATION_CAPACITY) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
  try {
    auto writer = std::make_unique<Writer>();
    auto& binding = writer->binding;
    if (!ScopePath(home, binding.basePath) || binding.basePath.back() != "dsh" || !OpenBase(binding) ||
        HomeIdentity(binding) != expectedHome || !OpenPublicationDirectory(binding)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    const int parent = binding.publication.Get();
    int status = Lock(parent, LOCK_SH);
    if (status != DSH_AUTHORITY_OK) return status;
    if (DirectReadMarkerAbsent(binding) || !LegacyReceiptAbsent(binding)) {
      status = Lock(parent, LOCK_EX);
      if (status != DSH_AUTHORITY_OK) return status;
      if (!BaseCurrent(binding) || !PersistReadDisableMarker(binding) || !RetireLegacyReceipt(binding)) {
        return DSH_AUTHORITY_UNAVAILABLE;
      }
      status = Lock(parent, LOCK_SH);
      if (status != DSH_AUTHORITY_OK) return status;
    }
    if (!CheckReadDisableMarker(binding, true) || !LegacyReceiptAbsent(binding)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    *handle = Writers().Add(std::move(writer));
    return *handle != 0 ? DSH_AUTHORITY_OK : DSH_AUTHORITY_BUSY;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_writer_finish(uint32_t handle, int committed) {
  try {
    const auto writer = Writers().Take(handle);
    if (!writer || (committed != 0 && committed != 1)) return DSH_AUTHORITY_UNAVAILABLE;
    if (writer->binding.publication.Get() >= 0) {
      return CheckReadDisableMarker(writer->binding, false) && LegacyReceiptAbsent(writer->binding) ?
          DSH_AUTHORITY_OK : DSH_AUTHORITY_UNAVAILABLE;
    }
    return !committed || writer->Commit() ? DSH_AUTHORITY_OK : DSH_AUTHORITY_UNAVAILABLE;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_unverified_host_begin(const char* home, uint32_t* handle) {
  if (handle == nullptr) return DSH_AUTHORITY_UNAVAILABLE;
  *handle = 0;
  try {
    auto owned = std::make_unique<Binding>();
    if (!ScopePath(home, owned->basePath) || owned->basePath.back() != "dsh" ||
        !OpenBase(*owned) || !OpenPublicationDirectory(*owned)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    const int parent = owned->publication.Get();
    int status = Lock(parent, LOCK_SH);
    if (status != DSH_AUTHORITY_OK) return status;
    if (!LegacyReceiptAbsent(*owned)) {
      status = Lock(parent, LOCK_EX);
      if (status != DSH_AUTHORITY_OK) return status;
      if (!BaseCurrent(*owned) || !RetireLegacyReceipt(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
      status = Lock(parent, LOCK_SH);
      if (status != DSH_AUTHORITY_OK) return status;
    }
    if (!BaseCurrent(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    // flock conversions are not atomic. Retry if a publisher won the gap.
    if (!LegacyReceiptAbsent(*owned)) return DSH_AUTHORITY_BUSY;
    if (!Sync(parent) || !BaseCurrent(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    *handle = UnverifiedHosts().Add(std::move(owned));
    return *handle != 0 ? DSH_AUTHORITY_OK : DSH_AUTHORITY_UNAVAILABLE;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" void dsh_authority_unverified_host_finish(uint32_t handle) {
  try {
    UnverifiedHosts().Take(handle);
  } catch (...) {}
}

extern "C" int dsh_authority_reader_begin(const char* home, const char* expected, char* generation,
    size_t generationCapacity, uint32_t* handle) {
  if (handle == nullptr) return DSH_AUTHORITY_UNAVAILABLE;
  *handle = 0;
  if (generation == nullptr || generationCapacity == 0 || expected == nullptr ||
      strnlen(expected, DSH_AUTHORITY_GENERATION_CAPACITY) == DSH_AUTHORITY_GENERATION_CAPACITY) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
  generation[0] = '\0';
  try {
    auto owned = std::make_unique<Binding>();
    if (!ScopePath(home, owned->basePath) || !OpenBase(*owned) || !OpenControl(*owned)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    if (!OpenPublicationDirectory(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    const int publication = Lock(owned->publication.Get(), LOCK_SH);
    if (publication != DSH_AUTHORITY_OK) return publication;
    if (!DirectReadMarkerAbsent(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    const int admitted = Lock(owned->gate.Get(), LOCK_EX);
    if (admitted != DSH_AUTHORITY_OK) return admitted;
    if (!StillBound(*owned) || !Quiet(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    const auto epoch = ReadEpoch(*owned);
    if (epoch.empty() || !StillBound(*owned)) return DSH_AUTHORITY_UNAVAILABLE;
    const std::string witness = Witness(*owned, epoch);
    if (witness.size() + 1 > generationCapacity || (*expected != '\0' && witness != expected)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    *handle = Readers().Add(std::move(owned));
    if (*handle == 0) return DSH_AUTHORITY_UNAVAILABLE;
    std::memcpy(generation, witness.c_str(), witness.size() + 1);
    return DSH_AUTHORITY_OK;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" void dsh_authority_reader_finish(uint32_t handle) {
  try {
    Readers().Take(handle);
  } catch (...) {
  }
}

#include "DshWorkspaceRecovery.inc"
