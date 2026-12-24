#include "DshWorkspaceRecovery.h"
#include "WorkspaceSha256.h"

#include <algorithm>

namespace {
using dsh::workspace::Sha256;

constexpr char kWorkspace[] = "workspace.json";
constexpr char kWorkspaceLedger[] = ".dshm-workspace-recovery-v1";
constexpr std::size_t kWorkspaceLimit = 1 << 20;
constexpr std::size_t kReceiptLimit = 1024;
constexpr std::size_t kFingerprintLimit = 64;
constexpr std::size_t kShaBytes = 64;
constexpr std::size_t kFileKeyBytes = 10 * sizeof(std::uint64_t);
constexpr std::string_view kProofPrefix = "ws1:";

struct WorkspaceDirs {
  Descriptor storage;
  Descriptor ledger;
  std::array<Identity, 2> identities{};
};

struct WorkspaceFile {
  Descriptor fd;
  struct stat info{};
  std::string bytes;
  std::string digest;
};

struct WorkspaceCapture {
  std::array<Identity, 2> roots{};
  std::string markerKey;
  std::string before;
  WorkspaceFile staged;
  bool attempted = false;
  std::string receiptKey;
};

struct RetirementTarget {
  std::string marker;
  std::string markerKey;
  std::string receiptKey;
};

struct WorkspacePlan {
  std::string proof;
  std::vector<RetirementTarget> targets;
};

bool Hex(std::string_view text) {
  return std::all_of(text.begin(), text.end(), [](char ch) {
    return (ch >= 'a' && ch <= 'f') || (ch >= '0' && ch <= '9');
  });
}

bool ValidSha(const char* digest) {
  return digest != nullptr && strnlen(digest, kShaBytes + 1) == kShaBytes &&
      Hex(std::string_view(digest, kShaBytes));
}

bool StageName(const char* name) {
  if (name == nullptr || strnlen(name, 42) != 41) return false;
  const std::string_view part(name, 41);
  return part.front() == '.' && part.substr(37) == ".tmp" && part[9] == '-' &&
      part[14] == '-' && part[19] == '-' && part[24] == '-' &&
      Hex(part.substr(1, 8)) && Hex(part.substr(10, 4)) && Hex(part.substr(15, 4)) &&
      Hex(part.substr(20, 4)) && Hex(part.substr(25, 12));
}

bool IsWriterMarker(std::string_view name) {
  return name.starts_with("writer-") && name.size() == 39 && Hex(name.substr(7));
}

void AppendWord(std::string& out, std::uint64_t value) {
  for (std::size_t i = 0; i < sizeof(value); ++i) {
    out.push_back(static_cast<char>((value >> (8 * i)) & 0xff));
  }
}

void AppendIdentity(std::string& out, const Identity& value) {
  AppendWord(out, value.device);
  AppendWord(out, value.inode);
  AppendWord(out, value.owner);
}

std::string FileKey(const struct stat& file) {
  std::string out;
  out.reserve(kFileKeyBytes);
  AppendIdentity(out, Identify(file));
  AppendWord(out, file.st_mode);
  AppendWord(out, file.st_nlink);
  AppendWord(out, file.st_size);
  AppendWord(out, file.st_mtim.tv_sec);
  AppendWord(out, file.st_mtim.tv_nsec);
  AppendWord(out, file.st_ctim.tv_sec);
  AppendWord(out, file.st_ctim.tv_nsec);
  return out;
}

std::string FileClaim(const WorkspaceFile& file) {
  return FileKey(file.info) + file.digest;
}

Descriptor WorkspaceDir(int parent, const char* name, dev_t device, Identity& output, bool privateMode) {
  Descriptor fd(openat(parent, name, kListDirectory));
  struct stat info{};
  if (fd.Get() < 0 || fstat(fd.Get(), &info) != 0 || !S_ISDIR(info.st_mode) ||
      info.st_dev != device || info.st_uid != geteuid() ||
      (privateMode && (info.st_mode & 07777) != 0700)) return Descriptor();
  output = Identify(info);
  return fd;
}

bool OpenWorkspaceDirs(const Binding& home, bool create, WorkspaceDirs& result) {
  const auto device = home.identities[0].device;
  result.storage = WorkspaceDir(home.home.Get(), "storages", device, result.identities[0], false);
  if (result.storage.Get() < 0) return false;
  if (create && mkdirat(home.base.Get(), kWorkspaceLedger, 0700) != 0 && errno != EEXIST) return false;
  result.ledger = WorkspaceDir(home.base.Get(), kWorkspaceLedger, device, result.identities[1], true);
  return result.ledger.Get() >= 0;
}

bool WorkspaceDirsCurrent(const Binding& home, const WorkspaceDirs& dirs) {
  WorkspaceDirs now;
  return StillBound(home) && OpenWorkspaceDirs(home, false, now) && now.identities == dirs.identities;
}

bool ReadWorkspaceFile(int parent, const char* name, std::size_t limit, WorkspaceFile& output) {
  struct stat named{};
  struct stat dir{};
  if (fstat(parent, &dir) != 0 || fstatat(parent, name, &named, AT_SYMLINK_NOFOLLOW) != 0 ||
      !S_ISREG(named.st_mode) || named.st_uid != geteuid() || named.st_dev != dir.st_dev ||
      named.st_nlink != 1 || named.st_size <= 0 || static_cast<std::uint64_t>(named.st_size) > limit) return false;
  output.fd = Descriptor(openat(parent, name, kOpenFile));
  if (output.fd.Get() < 0 || fstat(output.fd.Get(), &output.info) != 0 ||
      !SameFile(named, output.info)) return false;
  output.bytes.resize(static_cast<std::size_t>(output.info.st_size));
  struct stat after{};
  if (!ReadExact(output.fd.Get(), output.bytes.data(), output.bytes.size()) ||
      fstat(output.fd.Get(), &after) != 0 || !SameFile(after, output.info) ||
      fstatat(parent, name, &named, AT_SYMLINK_NOFOLLOW) != 0 || !SameFile(after, named)) return false;
  output.digest = Sha256(output.bytes);
  return true;
}

bool MarkerKey(const Binding& home, const std::string& name, std::string& out) {
  struct stat info{};
  if (!IsWriterMarker(name) || fstatat(home.control.Get(), name.c_str(), &info, AT_SYMLINK_NOFOLLOW) != 0 ||
      !Regular(info, home.identities[0].device, 0)) return false;
  out = FileKey(info);
  return true;
}

bool WriterMarkerKey(const Writer& writer, std::string& out) {
  struct stat held{};
  return MarkerKey(writer.binding, writer.markerName, out) &&
      fstat(writer.marker.Get(), &held) == 0 && FileKey(held) == out;
}

std::string OwnerEpoch(const Writer& writer) {
  return writer.markerName.substr(7) + "\n";
}

std::string ReceiptPrefix(const Binding& home, const WorkspaceDirs& scope, const std::string& marker,
    const std::string& markerKey, const WorkspaceFile& current) {
  std::string out = "DSHWORK1";
  for (const auto& identity : home.identities) AppendIdentity(out, identity);
  for (const auto& identity : scope.identities) AppendIdentity(out, identity);
  out += marker;
  out += markerKey;
  out += FileClaim(current);
  return out;
}

std::string ReceiptName(const std::string& marker) {
  return marker + ".receipt";
}

bool PublishReceipt(Binding& home, const WorkspaceDirs& scope, const std::string& marker,
    const std::string& receipt, std::string& installed) {
  const int dir = scope.ledger.Get();
  const std::string file = ReceiptName(marker);
  const std::string temporary = ".stage-" + marker;
  Descriptor fd;
  if (!WriteNew(dir, temporary.c_str(), receipt, fd) ||
      renameat2(dir, temporary.c_str(), dir, file.c_str(), RENAME_NOREPLACE) != 0) {
    if (fd.Get() >= 0) unlinkat(dir, temporary.c_str(), 0);
    return false;
  }
  struct stat info{};
  const Descriptor parent(openat(home.base.Get(), ".", kListDirectory));
  if (parent.Get() < 0 || !Sync(dir) || !Sync(parent.Get()) || fstat(fd.Get(), &info) != 0) return false;
  installed = FileKey(info);
  return true;
}

void RemoveReceipt(int ledger, const std::string& marker, const std::string& expected) {
  const auto name = ReceiptName(marker);
  struct stat info{};
  if (fstatat(ledger, name.c_str(), &info, AT_SYMLINK_NOFOLLOW) == 0 && FileKey(info) == expected) {
    unlinkat(ledger, name.c_str(), 0);
  }
}

void DropWorkspaceReceipt(Writer& writer) noexcept {
  try {
    const auto& evidence = writer.workspace;
    WorkspaceDirs dirs;
    if (evidence && !evidence->receiptKey.empty() &&
        OpenWorkspaceDirs(writer.binding, false, dirs) && evidence->roots == dirs.identities &&
        WorkspaceDirsCurrent(writer.binding, dirs)) {
      RemoveReceipt(dirs.ledger.Get(), writer.markerName, evidence->receiptKey);
    }
  } catch (...) {
  }
}

int StageWorkspace(Writer& writer, const char* temporary, const char* expected) {
  WorkspaceDirs scope;
  WorkspaceFile before;
  auto capture = std::make_shared<WorkspaceCapture>();
  if (writer.workspace || !StillBound(writer.binding) || ReadEpoch(writer.binding) != OwnerEpoch(writer) ||
      !OpenWorkspaceDirs(writer.binding, true, scope) ||
      !WriterMarkerKey(writer, capture->markerKey) ||
      !ReadWorkspaceFile(scope.storage.Get(), kWorkspace, kWorkspaceLimit, before) ||
      !ReadWorkspaceFile(scope.storage.Get(), temporary, kWorkspaceLimit, capture->staged) ||
      capture->staged.digest != expected || !WorkspaceDirsCurrent(writer.binding, scope) ||
      ReadEpoch(writer.binding) != OwnerEpoch(writer)) return DSH_AUTHORITY_UNAVAILABLE;
  capture->before = FileClaim(before);
  capture->roots = scope.identities;
  capture->staged.bytes.clear();
  writer.workspace = std::move(capture);
  return DSH_AUTHORITY_OK;
}

int CompleteWorkspace(Writer& writer) {
  auto capture = writer.workspace;
  if (!capture || capture->attempted) return DSH_AUTHORITY_UNAVAILABLE;
  capture->attempted = true;

  WorkspaceDirs scope;
  WorkspaceFile current;
  struct stat installed{};
  std::string marker;
  if (!StillBound(writer.binding) || ReadEpoch(writer.binding) != OwnerEpoch(writer) ||
      !OpenWorkspaceDirs(writer.binding, false, scope) || scope.identities != capture->roots ||
      !WriterMarkerKey(writer, marker) || marker != capture->markerKey ||
      !ReadWorkspaceFile(scope.storage.Get(), kWorkspace, kWorkspaceLimit, current) ||
      fstat(capture->staged.fd.Get(), &installed) != 0 || !SameFile(installed, current.info) ||
      current.digest != capture->staged.digest || !WorkspaceDirsCurrent(writer.binding, scope) ||
      ReadEpoch(writer.binding) != OwnerEpoch(writer)) return DSH_AUTHORITY_UNAVAILABLE;

  const std::string record = ReceiptPrefix(writer.binding, scope, writer.markerName, marker, current) +
      capture->before;
  return PublishReceipt(writer.binding, scope, writer.markerName, record, capture->receiptKey)
      ? DSH_AUTHORITY_OK : DSH_AUTHORITY_UNAVAILABLE;
}

bool DirtyMarkers(const Binding& home, std::vector<std::string>& markers) {
  Descriptor fd(openat(home.control.Get(), ".", kListDirectory));
  if (fd.Get() < 0) return false;
  DIR* raw = fdopendir(fd.Get());
  if (raw == nullptr) return false;
  fd.Release();
  const auto closeDirectory = [](DIR* directory) { closedir(directory); };
  const std::unique_ptr<DIR, decltype(closeDirectory)> entries(raw, closeDirectory);
  for (;;) {
    errno = 0;
    const auto* entry = readdir(entries.get());
    if (entry == nullptr) {
      if (errno != 0) return false;
      break;
    }
    const std::string_view name(entry->d_name);
    if (name == "." || name == ".." || name == kGate || name == kEpoch) continue;
    if (markers.size() >= kFingerprintLimit || !IsWriterMarker(name)) return false;
    markers.emplace_back(name);
  }
  std::sort(markers.begin(), markers.end());
  return !markers.empty();
}

bool BuildWorkspacePlan(const Binding& home, const WorkspaceDirs& scope, const char* validated,
    WorkspacePlan& result) {
  if (!WorkspaceDirsCurrent(home, scope)) return false;
  const std::string epoch = ReadEpoch(home);
  WorkspaceFile current;
  std::vector<std::string> dirty;
  if (epoch.empty() || !ReadWorkspaceFile(scope.storage.Get(), kWorkspace, kWorkspaceLimit, current) ||
      current.digest != validated || !DirtyMarkers(home, dirty)) return false;
  std::string fingerprint = Witness(home, epoch);
  for (const auto& identity : scope.identities) AppendIdentity(fingerprint, identity);
  fingerprint += FileClaim(current);
  for (const auto& name : dirty) {
    std::string key;
    if (!MarkerKey(home, name, key)) return false;
    fingerprint += name;
    fingerprint += key;
    const auto receipt = ReceiptName(name);
    struct stat observed{};
    if (fstatat(scope.ledger.Get(), receipt.c_str(), &observed, AT_SYMLINK_NOFOLLOW) != 0) {
      if (errno != ENOENT) return false;
      fingerprint.push_back('0');
      continue;
    }
    WorkspaceFile file;
    if (!ReadWorkspaceFile(scope.ledger.Get(), receipt.c_str(), kReceiptLimit, file) ||
        (file.info.st_mode & 07777) != 0600) return false;
    const std::string receiptKey = FileKey(file.info);
    fingerprint.push_back('1');
    fingerprint += receiptKey;
    fingerprint += file.digest;
    const std::string prefix = ReceiptPrefix(home, scope, name, key, current);
    if (file.bytes.starts_with(prefix) && file.bytes.size() == prefix.size() + kFileKeyBytes + kShaBytes &&
        Hex(std::string_view(file.bytes).substr(file.bytes.size() - kShaBytes))) {
      result.targets.push_back({name, std::move(key), receiptKey});
    }
  }
  struct stat named{};
  if (result.targets.empty() || !WorkspaceDirsCurrent(home, scope) || ReadEpoch(home) != epoch ||
      fstatat(scope.storage.Get(), kWorkspace, &named, AT_SYMLINK_NOFOLLOW) != 0 ||
      !SameFile(named, current.info)) return false;
  result.proof = std::string(kProofPrefix) + Sha256(fingerprint);
  return true;
}

int LockWorkspaceRecovery(const char* path, Binding& home) {
  if (!ScopePath(path, home.basePath) || !OpenBase(home) || !OpenControl(home)) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
  return Lock(home.gate.Get(), LOCK_EX);
}

bool AdvanceWorkspaceEpoch(const Binding& home, const WorkspaceDirs& dirs) {
  const std::string epoch = NewEpoch();
  if (epoch.empty()) return false;
  const std::string temporary = "epoch-" + epoch.substr(0, epoch.size() - 1);
  Descriptor staged;
  return WriteNew(dirs.ledger.Get(), temporary.c_str(), epoch, staged) &&
      renameat(dirs.ledger.Get(), temporary.c_str(), home.control.Get(), kEpoch) == 0 &&
      Sync(home.control.Get());
}
}

extern "C" int dsh_authority_workspace_stage(uint32_t writer, const char* temporary, const char* expected) {
  if (!StageName(temporary) || !ValidSha(expected)) return DSH_AUTHORITY_UNAVAILABLE;
  try {
    return Writers().With(writer, [=](Writer& owned) { return StageWorkspace(owned, temporary, expected); });
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_workspace_complete(uint32_t writer) {
  try {
    return Writers().With(writer, CompleteWorkspace);
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_workspace_plan(const char* home, const char* validated,
    char* proof, size_t proofCapacity) {
  if (proof == nullptr || proofCapacity < DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
  proof[0] = '\0';
  if (!ValidSha(validated)) return DSH_AUTHORITY_UNAVAILABLE;
  try {
    Binding binding;
    const int locked = LockWorkspaceRecovery(home, binding);
    if (locked != DSH_AUTHORITY_OK) return locked;
    WorkspaceDirs scope;
    WorkspacePlan plan;
    if (!OpenWorkspaceDirs(binding, false, scope) || !BuildWorkspacePlan(binding, scope, validated, plan)) {
      return DSH_AUTHORITY_UNAVAILABLE;
    }
    std::memcpy(proof, plan.proof.c_str(), plan.proof.size() + 1);
    return DSH_AUTHORITY_OK;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}

extern "C" int dsh_authority_workspace_retire(const char* home, const char* validated,
    const char* proof, uint32_t* retired) {
  if (retired == nullptr) return DSH_AUTHORITY_UNAVAILABLE;
  *retired = 0;
  if (!ValidSha(validated) || proof == nullptr ||
      strnlen(proof, DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY) != DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY - 1) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
  try {
    Binding binding;
    const int locked = LockWorkspaceRecovery(home, binding);
    if (locked != DSH_AUTHORITY_OK) return locked;
    WorkspaceDirs scope;
    WorkspacePlan plan;
    if (!OpenWorkspaceDirs(binding, false, scope) || !BuildWorkspacePlan(binding, scope, validated, plan) ||
        plan.proof != proof || !AdvanceWorkspaceEpoch(binding, scope)) return DSH_AUTHORITY_UNAVAILABLE;
    for (const auto& item : plan.targets) {
      std::string current;
      if (!WorkspaceDirsCurrent(binding, scope) || !MarkerKey(binding, item.marker, current) ||
          current != item.markerKey || unlinkat(binding.control.Get(), item.marker.c_str(), 0) != 0 ||
          !Sync(binding.control.Get())) return DSH_AUTHORITY_UNAVAILABLE;
      ++*retired;
      RemoveReceipt(scope.ledger.Get(), item.marker, item.receiptKey);
    }
    return DSH_AUTHORITY_OK;
  } catch (...) {
    return DSH_AUTHORITY_UNAVAILABLE;
  }
}
