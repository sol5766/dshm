#include "DirectDurableZstd.h"
#include "DirectFileAt.h"
#include "DirectBindingReceipt.h"
#include "DshAuthority.h"
#include "DirectPosix.h"

#include <cerrno>
#include <cmath>
#include <cstring>
#include <limits>
#include <map>
#include <mutex>
#include <napi/native_api.h>
#include <sys/stat.h>
#include <utility>

namespace {
constexpr std::size_t kMaxLeases = 64;

struct AuthorityRead {
  std::uint32_t handle = 0;

  ~AuthorityRead() {
    if (handle != 0) dsh_authority_reader_finish(handle);
  }
};

template<typename Resource>
class Leases {
  struct Lease {
    napi_env env;
    std::shared_ptr<Resource> value;
  };

 public:
  std::uint32_t Insert(napi_env env, std::unique_ptr<Resource> resource) {
    const std::lock_guard lock(mutex_);
    if (entries_.size() >= kMaxLeases || next_ > std::numeric_limits<std::uint32_t>::max()) {
      return 0;
    }
    const auto token = static_cast<std::uint32_t>(next_++);
    entries_.emplace(token, Lease{env, std::move(resource)});
    return token;
  }

  std::shared_ptr<Resource> Acquire(napi_env env, std::uint32_t token) {
    const std::lock_guard lock(mutex_);
    const auto item = entries_.find(token);
    if (item == entries_.end() || item->second.env != env) return {};
    return item->second.value;
  }

  void Close(napi_env env, std::uint32_t token) {
    const std::lock_guard lock(mutex_);
    const auto item = entries_.find(token);
    if (item != entries_.end() && item->second.env == env) entries_.erase(item);
  }

  void Cleanup(napi_env env) {
    const std::lock_guard lock(mutex_);
    for (auto item = entries_.begin(); item != entries_.end();) {
      if (item->second.env == env) {
        item = entries_.erase(item);
      } else {
        ++item;
      }
    }
  }

 private:
  std::mutex mutex_;
  std::map<std::uint32_t, Lease> entries_;
  std::uint64_t next_ = 1;
};

Leases<DirectHome>& Registry() {
  static Leases<DirectHome> leases;
  return leases;
}

Leases<AuthorityRead>& AuthorityRegistry() {
  static Leases<AuthorityRead> leases;
  return leases;
}

Leases<DirectBindingReadLease>& BindingRegistry() {
  static Leases<DirectBindingReadLease> leases;
  return leases;
}

void OnCleanup(void* env) {
  const auto context = static_cast<napi_env>(env);
  BindingRegistry().Cleanup(context);
  AuthorityRegistry().Cleanup(context);
  Registry().Cleanup(context);
}

napi_value Undefined(napi_env env) {
  napi_value value = nullptr;
  napi_get_undefined(env, &value);
  return value;
}

napi_value Boolean(napi_env env, bool result) {
  napi_value value = nullptr;
  napi_get_boolean(env, result, &value);
  return value;
}

template<std::size_t N>
bool Args(napi_env env, napi_callback_info info, napi_value (&args)[N]) {
  std::size_t count = N;
  return napi_get_cb_info(env, info, &count, args, nullptr, nullptr) == napi_ok && count == N;
}

bool String(napi_env env, napi_value value, std::size_t limit, std::string& result) {
  std::size_t length = 0;
  if (napi_get_value_string_utf8(env, value, nullptr, 0, &length) != napi_ok || length > limit) {
    return false;
  }
  std::string buffer(length + 1, '\0');
  std::size_t actual = 0;
  if (napi_get_value_string_utf8(env, value, buffer.data(), buffer.size(), &actual) != napi_ok ||
      actual != length) {
    return false;
  }
  buffer.resize(length);
  result = std::move(buffer);
  return true;
}

bool Unsigned(napi_env env, napi_value value, std::uint32_t limit, std::uint32_t& result) {
  double number = 0;
  if (napi_get_value_double(env, value, &number) != napi_ok ||
      !std::isfinite(number) || number <= 0 || number > limit || number != std::floor(number)) {
    return false;
  }
  result = static_cast<std::uint32_t>(number);
  return true;
}

bool Token(napi_env env, napi_value value, std::uint32_t& result) {
  return Unsigned(env, value, std::numeric_limits<std::uint32_t>::max(), result);
}

// Deadlines use 0 for "no deadline", which the ordinary limit parser rejects.
bool UnsignedZero(napi_env env, napi_value value, std::uint32_t limit, std::uint32_t& result) {
  double number = 0;
  if (napi_get_value_double(env, value, &number) != napi_ok ||
      !std::isfinite(number) || number < 0 || number > limit || number != std::floor(number)) {
    return false;
  }
  result = static_cast<std::uint32_t>(number);
  return true;
}

bool Path(napi_env env, napi_value value, std::vector<std::string>& result) {
  bool array = false;
  std::uint32_t length = 0;
  if (napi_is_array(env, value, &array) != napi_ok || !array ||
      napi_get_array_length(env, value, &length) != napi_ok || length > kDirectMaxDepth) return false;
  result.reserve(length);
  for (std::uint32_t index = 0; index < length; ++index) {
    napi_value segment = nullptr;
    std::string component;
    if (napi_get_element(env, value, index, &segment) != napi_ok ||
        !String(env, segment, kDirectMaxComponent, component)) return false;
    result.push_back(std::move(component));
  }
  return true;
}

bool SetString(napi_env env, napi_value object, const char* name, const std::string& text) {
  napi_value value = nullptr;
  return napi_create_string_utf8(env, text.data(), text.size(), &value) == napi_ok &&
      napi_set_named_property(env, object, name, value) == napi_ok;
}

bool SetData(napi_env env, napi_value object, const std::vector<std::uint8_t>& data) {
  napi_value value = nullptr;
  void* bytes = nullptr;
  if (napi_create_arraybuffer(env, data.size(), &bytes, &value) != napi_ok) return false;
  if (!data.empty()) std::memcpy(bytes, data.data(), data.size());
  return napi_set_named_property(env, object, "data", value) == napi_ok;
}

// The ArrayBuffer owns the heap vector from the moment the external buffer is
// created. This finalizer may run on the JS thread, on a GC thread or during
// env teardown, so it must be a plain delete: no Node-API, no env, no state.
void FinalizeSessionBytes(napi_env, void*, void* hint) noexcept {
  delete static_cast<std::vector<std::uint8_t>*>(hint);
}

// Consumes `data` into `object.data`. Only a decoded session above the
// historical 8 MiB read cap tries the zero-copy external buffer; everything
// else keeps the ordinary SetData copy so small reads are untouched.
bool SetSessionData(napi_env env, napi_value object, std::vector<std::uint8_t>& data) {
  if (data.size() <= kDirectMaxBytes) return SetData(env, object, data);

  std::vector<std::uint8_t>* owner = nullptr;
  try {
    owner = new std::vector<std::uint8_t>(std::move(data));
  } catch (...) {
    // Allocation failed before the move, so `data` still holds every byte.
    return SetData(env, object, data);
  }

  napi_value value = nullptr;
  const napi_status status = napi_create_external_arraybuffer(
      env, owner->data(), owner->size(), FinalizeSessionBytes, owner, &value);
  if (status == napi_ok) {
    // The ArrayBuffer is now the single owner. If the property cannot be set,
    // the value becomes unreachable and the finalizer releases it exactly once;
    // it is never freed early while ArkTS may still reference it.
    return napi_set_named_property(env, object, "data", value) == napi_ok;
  }

  // No finalizer was registered, so ownership is still local. Recover the
  // vector and keep the historical copy; bytes, first frame and stamp stay
  // identical when external buffers are unavailable.
  data = std::move(*owner);
  delete owner;

  bool pending = false;
  if (napi_is_exception_pending(env, &pending) != napi_ok || pending) {
    // With an exception pending every further Node-API call fails, and the
    // exception must reach JS instead of being masked by a partial result.
    return false;
  }
  return SetData(env, object, data);
}

std::string StampPrefix(std::uint32_t token) {
  return std::to_string(token) + "/";
}

napi_value TryAuthorityRead(napi_env env, napi_callback_info info) {
  try {
    napi_value args[2]{};
    std::string home;
    std::string expected;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, home) ||
        !String(env, args[1], DSH_AUTHORITY_GENERATION_CAPACITY - 1, expected) ||
        home.find('\0') != std::string::npos || expected.find('\0') != std::string::npos) {
      return Undefined(env);
    }
    auto authority = std::make_unique<AuthorityRead>();
    char generation[DSH_AUTHORITY_GENERATION_CAPACITY]{};
    if (dsh_authority_reader_begin(home.c_str(), expected.c_str(), generation, sizeof(generation),
        &authority->handle) != DSH_AUTHORITY_OK) {
      return Undefined(env);
    }

    napi_value result = nullptr;
    if (napi_create_object(env, &result) != napi_ok ||
        !SetString(env, result, "generation", generation)) return Undefined(env);

    const std::uint32_t handle = AuthorityRegistry().Insert(env, std::move(authority));
    if (handle == 0) return Undefined(env);
    napi_value value = nullptr;
    if (napi_create_uint32(env, handle, &value) != napi_ok ||
        napi_set_named_property(env, result, "handle", value) != napi_ok) {
      AuthorityRegistry().Close(env, handle);
      return Undefined(env);
    }
    return result;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value CloseAuthorityRead(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::uint32_t handle = 0;
    if (Args(env, info, args) && Token(env, args[0], handle)) AuthorityRegistry().Close(env, handle);
  } catch (...) {
    return Undefined(env);
  }
  return Undefined(env);
}

napi_value StorageBindingWorkingDirectory(napi_env env, napi_callback_info info) {
  try {
    napi_value extra[1]{};
    std::size_t count = 1;
    std::string path;
    napi_value output = nullptr;
    if (napi_get_cb_info(env, info, &count, extra, nullptr, nullptr) != napi_ok || count != 0 ||
        !ReadStorageBindingWorkingDirectory(path) ||
        napi_create_string_utf8(env, path.data(), path.size(), &output) != napi_ok) return Undefined(env);
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value InspectBindingConfigPath(napi_env env, napi_callback_info info) {
  try {
    napi_value args[2]{};
    std::string path;
    bool document = false;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path) ||
        napi_get_value_bool(env, args[1], &document) != napi_ok) return Undefined(env);
    StorageBindingConfigPathData output;
    if (!InspectStorageBindingConfigPath(path, document, output)) return Undefined(env);
    napi_value result = nullptr;
    napi_value size = nullptr;
    if (napi_create_object(env, &result) != napi_ok ||
        !SetString(env, result, "state", output.state) ||
        !SetString(env, result, "identity", output.identity) ||
        napi_create_uint32(env, output.size, &size) != napi_ok ||
        napi_set_named_property(env, result, "size", size) != napi_ok) return Undefined(env);
    return result;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value ReadBindingConfigDocument(napi_env env, napi_callback_info info) {
  try {
    napi_value args[3]{};
    std::string path;
    std::string expected;
    std::uint32_t maximum = 0;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path) ||
        !String(env, args[1], kStorageBindingConfigIdentityBytes, expected) ||
        !Unsigned(env, args[2], kStorageBindingConfigBytes, maximum)) return Undefined(env);
    std::vector<std::uint8_t> data;
    if (!ReadStorageBindingConfigDocument(path, expected, maximum, data)) return Undefined(env);
    napi_value output = nullptr;
    void* bytes = nullptr;
    if (napi_create_arraybuffer(env, data.size(), &bytes, &output) != napi_ok) return Undefined(env);
    if (!data.empty()) std::memcpy(bytes, data.data(), data.size());
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value StorageBindingConfigDirectory(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::string path;
    std::string identity;
    napi_value output = nullptr;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path) ||
        !StampStorageBindingConfigDirectory(path, identity) ||
        napi_create_string_utf8(env, identity.data(), identity.size(), &output) != napi_ok) return Undefined(env);
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value ReadBindingReceipt(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::string home;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, home)) return Undefined(env);
    DirectBindingReceiptData receipt;
    if (!ReadDirectBindingReceipt(home, receipt)) return Undefined(env);
    napi_value output = nullptr;
    if (napi_create_object(env, &output) != napi_ok ||
        !SetString(env, output, "text", receipt.text) ||
        !SetString(env, output, "stamp", receipt.stamp) ||
        !SetString(env, output, "base", receipt.base) ||
        !SetString(env, output, "home", receipt.home) ||
        !SetString(env, output, "storages", receipt.storages) ||
        !SetString(env, output, "sessions", receipt.sessions)) return Undefined(env);
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value AcquireBindingRead(napi_env env, napi_callback_info info) {
  try {
    napi_value args[2]{};
    std::string home;
    std::string stamp;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, home) ||
        !String(env, args[1], kDirectBindingStampBytes, stamp)) return Undefined(env);
    auto lease = TryAcquireDirectBindingRead(home, stamp);
    if (!lease) return Undefined(env);
    const std::uint32_t handle = BindingRegistry().Insert(env, std::move(lease));
    if (handle == 0) return Undefined(env);
    napi_value value = nullptr;
    if (napi_create_uint32(env, handle, &value) != napi_ok) {
      BindingRegistry().Close(env, handle);
      return Undefined(env);
    }
    return value;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value CloseBindingRead(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::uint32_t handle = 0;
    if (Args(env, info, args) && Token(env, args[0], handle)) BindingRegistry().Close(env, handle);
  } catch (...) {
    return Undefined(env);
  }
  return Undefined(env);
}

napi_value Open(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::string path;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path)) return Undefined(env);
    auto home = DirectHome::Open(path);
    if (!home) return Undefined(env);
    const std::uint32_t token = Registry().Insert(env, std::move(home));
    if (token == 0) return Undefined(env);
    napi_value value = nullptr;
    if (napi_create_uint32(env, token, &value) != napi_ok) {
      Registry().Close(env, token);
      return Undefined(env);
    }
    return value;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value List(napi_env env, napi_callback_info info) {
  try {
    napi_value args[3]{};
    std::uint32_t token = 0;
    std::uint32_t limit = 0;
    std::vector<std::string> path;
    if (!Args(env, info, args) || !Token(env, args[0], token) || !Path(env, args[1], path) ||
        !Unsigned(env, args[2], kDirectMaxEntries, limit)) return Undefined(env);
    const auto home = Registry().Acquire(env, token);
    std::vector<DirectEntry> entries;
    std::string stamp;
    if (!home || !home->List(path, limit, entries, stamp)) return Undefined(env);

    napi_value array = nullptr;
    napi_value output = nullptr;
    if (napi_create_array_with_length(env, entries.size(), &array) != napi_ok ||
        napi_create_object(env, &output) != napi_ok ||
        napi_set_named_property(env, output, "entries", array) != napi_ok ||
        !SetString(env, output, "stamp", StampPrefix(token) + stamp)) {
      return Undefined(env);
    }
    for (std::size_t index = 0; index < entries.size(); ++index) {
      const auto& entry = entries[index];
      napi_value object = nullptr;
      if (napi_create_object(env, &object) != napi_ok || !SetString(env, object, "name", entry.name) ||
          !SetString(env, object, "kind", entry.kind == DirectEntryKind::File ? "file" : "directory") ||
          napi_set_element(env, array, static_cast<std::uint32_t>(index), object) != napi_ok) {
        return Undefined(env);
      }
    }
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value ProbeSessionDirectory(napi_env env, napi_callback_info info) {
  try {
    napi_value args[3]{};
    std::uint32_t token = 0;
    std::string project;
    std::string name;
    if (!Args(env, info, args) || !Token(env, args[0], token) ||
        !String(env, args[1], kDirectMaxComponent, project) ||
        !String(env, args[2], kDirectMaxComponent, name)) return Undefined(env);
    const auto home = Registry().Acquire(env, token);
    bool present = false;
    std::string stamp;
    if (!home || !home->ProbeSessionDirectory(project, name, present, stamp)) return Undefined(env);

    napi_value output = nullptr;
    napi_value exists = nullptr;
    if (napi_create_object(env, &output) != napi_ok ||
        napi_get_boolean(env, present, &exists) != napi_ok ||
        napi_set_named_property(env, output, "present", exists) != napi_ok ||
        !SetString(env, output, "stamp", StampPrefix(token) + stamp)) return Undefined(env);
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value Read(napi_env env, napi_callback_info info) {
  try {
    napi_value args[4]{};
    std::uint32_t token = 0;
    std::uint32_t limit = 0;
    bool prefix = false;
    std::vector<std::string> path;
    if (!Args(env, info, args) || !Token(env, args[0], token) || !Path(env, args[1], path) ||
        !Unsigned(env, args[2], kDirectMaxBytes, limit) ||
        napi_get_value_bool(env, args[3], &prefix) != napi_ok) return Undefined(env);
    const auto home = Registry().Acquire(env, token);
    std::vector<std::uint8_t> data;
    std::string stamp;
    napi_value output = nullptr;
    if (!home || !home->Read(path, limit, prefix, data, stamp) ||
        napi_create_object(env, &output) != napi_ok || !SetData(env, output, data) ||
        !SetString(env, output, "stamp", StampPrefix(token) + stamp)) {
      return Undefined(env);
    }
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

// The only 16 MiB entry point. DirectHome::ReadSession re-derives the file class
// from the resolved path and owns the stored and decoded bytes in one lease.
napi_value ReadSessionDirect(napi_env env, napi_callback_info info) {
  try {
    napi_value args[4]{};
    std::uint32_t token = 0;
    std::uint32_t limit = 0;
    std::uint32_t deadline = 0;
    std::vector<std::string> path;
    if (!Args(env, info, args) || !Token(env, args[0], token) || !Path(env, args[1], path) ||
        !Unsigned(env, args[2], kDirectMaxSessionBytes, limit) ||
        !UnsignedZero(env, args[3], kDirectMaxReadDeadlineMs, deadline)) return Undefined(env);
    const auto home = Registry().Acquire(env, token);
    std::vector<std::uint8_t> data;
    std::size_t firstFrameBytes = 0;
    std::string stamp;
    napi_value output = nullptr;
    napi_value frame = nullptr;
    if (!home || !home->ReadSession(path, limit, deadline, data, firstFrameBytes, stamp) ||
        napi_create_object(env, &output) != napi_ok || !SetSessionData(env, output, data) ||
        napi_create_uint32(env, static_cast<std::uint32_t>(firstFrameBytes), &frame) != napi_ok ||
        napi_set_named_property(env, output, "firstFrameBytes", frame) != napi_ok ||
        !SetString(env, output, "stamp", StampPrefix(token) + stamp)) {
      return Undefined(env);
    }
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value Verify(napi_env env, napi_callback_info info) {
  try {
    napi_value args[3]{};
    std::uint32_t token = 0;
    std::vector<std::string> path;
    std::string stamp;
    if (!Args(env, info, args) || !Token(env, args[0], token) || !Path(env, args[1], path) ||
        !String(env, args[2], kDirectMaxStamp, stamp)) return Boolean(env, false);
    const std::string prefix = StampPrefix(token);
    if (!stamp.starts_with(prefix)) return Boolean(env, false);
    const auto home = Registry().Acquire(env, token);
    return Boolean(env, home && home->Verify(path, stamp.substr(prefix.size())));
  } catch (...) {
    return Boolean(env, false);
  }
}

napi_value IsChildAbsent(napi_env env, napi_callback_info info) {
  try {
    napi_value args[2]{};
    std::uint32_t token = 0;
    std::string name;
    if (!Args(env, info, args) || !Token(env, args[0], token) ||
        !String(env, args[1], kDirectMaxComponent, name)) return Boolean(env, false);
    const auto home = Registry().Acquire(env, token);
    return Boolean(env, home && home->ChildAbsent(name));
  } catch (...) {
    return Boolean(env, false);
  }
}

napi_value StampGrantedDirectory(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::string path, stamp;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path) ||
        !StampDirectGrantedDirectory(path, stamp)) return Undefined(env);
    napi_value value = nullptr;
    return napi_create_string_utf8(env, stamp.data(), stamp.size(), &value) == napi_ok ? value : Undefined(env);
  } catch (...) {
    return Undefined(env);
  }
}

napi_value StampRoot(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::uint32_t token = 0;
    if (!Args(env, info, args) || !Token(env, args[0], token)) return Undefined(env);
    const auto home = Registry().Acquire(env, token);
    std::string stamp;
    if (!home || !home->StampDirectory(stamp)) return Undefined(env);
    stamp.insert(0, StampPrefix(token));
    napi_value value = nullptr;
    if (napi_create_string_utf8(env, stamp.data(), stamp.size(), &value) != napi_ok) {
      return Undefined(env);
    }
    return value;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value Close(napi_env env, napi_callback_info info) {
  try {
    napi_value args[1]{};
    std::uint32_t token = 0;
    if (Args(env, info, args) && Token(env, args[0], token)) Registry().Close(env, token);
  } catch (...) {
    return Undefined(env);
  }
  return Undefined(env);
}

napi_value Decode(napi_env env, napi_callback_info info) {
  try {
    napi_value args[2]{};
    void* input = nullptr;
    std::size_t bytes = 0;
    std::uint32_t limit = 0;
    if (!Args(env, info, args) || napi_get_arraybuffer_info(env, args[0], &input, &bytes) != napi_ok ||
        bytes > kDirectMaxBytes || !Unsigned(env, args[1], kDirectMaxBytes, limit)) return Undefined(env);
    std::vector<std::uint8_t> data;
    std::size_t firstFrameBytes = 0;
    if (DecodeDurableZstd(static_cast<const std::uint8_t*>(input), bytes, limit, data, &firstFrameBytes) !=
        DirectDecodeStatus::Ok) return Undefined(env);

    napi_value frame = nullptr;
    napi_value output = nullptr;
    if (napi_create_uint32(env, static_cast<std::uint32_t>(firstFrameBytes), &frame) != napi_ok ||
        napi_create_object(env, &output) != napi_ok || !SetData(env, output, data) ||
        napi_set_named_property(env, output, "firstFrameBytes", frame) != napi_ok) {
      return Undefined(env);
    }
    return output;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value ListInstalledCoreDirectories(napi_env env, napi_callback_info info) {
  constexpr std::uint32_t kMaxCoreCandidates = 1024;
  try {
    napi_value args[2]{};
    std::string path;
    std::vector<std::string> components;
    std::uint32_t length = 0;
    bool array = false;
    if (!Args(env, info, args) || !String(env, args[0], kDirectMaxPath, path) ||
        !dsh::posix::SplitAbsolute(path, components) || components.size() < 3 ||
        components[components.size() - 2] != "dsh" || components.back() != "cores" ||
        napi_is_array(env, args[1], &array) != napi_ok || !array ||
        napi_get_array_length(env, args[1], &length) != napi_ok || length > kMaxCoreCandidates) {
      return Undefined(env);
    }
    const auto root = dsh::posix::OpenAbsoluteDirectory(components);
    struct stat before{};
    if (root.Get() < 0 || fstat(root.Get(), &before) != 0 || before.st_uid != geteuid()) {
      return Undefined(env);
    }

    napi_value installed = nullptr;
    if (napi_create_array(env, &installed) != napi_ok) return Undefined(env);
    std::uint32_t index = 0;
    for (std::uint32_t i = 0; i < length; ++i) {
      napi_value entry = nullptr;
      std::string name;
      if (napi_get_element(env, args[1], i, &entry) != napi_ok ||
          !String(env, entry, dsh::posix::kMaxComponent, name) || !dsh::posix::ValidComponent(name)) {
        return Undefined(env);
      }
      struct stat status{};
      int rc;
      do { rc = fstatat(root.Get(), name.c_str(), &status, 0); } while (rc != 0 && errno == EINTR);
      // CoreStore keeps the directories found before the first failed stat.
      if (rc != 0) break;
      if (S_ISDIR(status.st_mode) && napi_set_element(env, installed, index++, entry) != napi_ok) {
        return Undefined(env);
      }
    }

    const auto current = dsh::posix::OpenAbsoluteDirectory(components);
    struct stat after{};
    if (current.Get() < 0 || fstat(current.Get(), &after) != 0 ||
        before.st_dev != after.st_dev || before.st_ino != after.st_ino || before.st_uid != after.st_uid ||
        before.st_ctim.tv_sec != after.st_ctim.tv_sec || before.st_ctim.tv_nsec != after.st_ctim.tv_nsec) {
      return Undefined(env);
    }
    return installed;
  } catch (...) {
    return Undefined(env);
  }
}

napi_value Initialize(napi_env env, napi_value exports) {
  const napi_property_descriptor methods[] = {
    {"tryAcquireDirectAuthorityRead", nullptr, TryAuthorityRead, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"closeDirectAuthorityRead", nullptr, CloseAuthorityRead, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readStorageBindingWorkingDirectory", nullptr, StorageBindingWorkingDirectory, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stampStorageBindingConfigDirectory", nullptr, StorageBindingConfigDirectory, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"inspectStorageBindingConfigPath", nullptr, InspectBindingConfigPath, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readStorageBindingConfigDocument", nullptr, ReadBindingConfigDocument, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readDirectBindingReceipt", nullptr, ReadBindingReceipt, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"tryAcquireDirectBindingRead", nullptr, AcquireBindingRead, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"closeDirectBindingRead", nullptr, CloseBindingRead, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"openDirectHome", nullptr, Open, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"listDirect", nullptr, List, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"probeDirectSessionDirectory", nullptr, ProbeSessionDirectory, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readDirect", nullptr, Read, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"readDirectSessionSource", nullptr, ReadSessionDirect, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"listDirectInstalledCoreDirectories", nullptr, ListInstalledCoreDirectories, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"verifyDirect", nullptr, Verify, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"isDirectChildAbsent", nullptr, IsChildAbsent, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stampDirectGrantedDirectory", nullptr, StampGrantedDirectory, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stampDirectDirectory", nullptr, StampRoot, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"closeDirect", nullptr, Close, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"decodeDurableZstd", nullptr, Decode, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  if (napi_add_env_cleanup_hook(env, OnCleanup, env) != napi_ok ||
      napi_define_properties(env, exports, sizeof(methods) / sizeof(methods[0]), methods) != napi_ok) {
    return nullptr;
  }
  return exports;
}

napi_module kModule{1, 0, nullptr, Initialize, "dshdirect", nullptr, {nullptr}};
}

extern "C" __attribute__((constructor)) void RegisterDirectNative() {
  napi_module_register(&kModule);
}
