#pragma once

#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <vector>

inline constexpr std::size_t kDirectBindingReceiptBytes = 2048;
inline constexpr std::size_t kDirectBindingStampBytes = 71;

struct DirectBindingReceiptData {
  std::string text;
  std::string stamp;
  std::string base;
  std::string home;
  std::string storages;
  std::string sessions;
};

class DirectBindingReadLease {
 public:
  ~DirectBindingReadLease();
  DirectBindingReadLease(const DirectBindingReadLease&) = delete;
  DirectBindingReadLease& operator=(const DirectBindingReadLease&) = delete;

 private:
  explicit DirectBindingReadLease(int directory);
  friend std::unique_ptr<DirectBindingReadLease> TryAcquireDirectBindingRead(
      const std::string&, const std::string&);

  int directory_;
};

bool ReadDirectBindingReceipt(const std::string& home, DirectBindingReceiptData& output);
std::unique_ptr<DirectBindingReadLease> TryAcquireDirectBindingRead(
    const std::string& home, const std::string& stamp);

bool ReadStorageBindingWorkingDirectory(std::string& output);
bool StampStorageBindingConfigDirectory(const std::string& path, std::string& output);

inline constexpr std::size_t kStorageBindingConfigBytes = 1024 * 1024;
inline constexpr std::size_t kStorageBindingConfigIdentityBytes = 512;

struct StorageBindingConfigPathData {
  std::string state;
  std::string identity;
  std::uint32_t size{};
};

bool InspectStorageBindingConfigPath(const std::string& path, bool document,
    StorageBindingConfigPathData& output);
bool ReadStorageBindingConfigDocument(const std::string& path, const std::string& expected,
    std::size_t maximum, std::vector<std::uint8_t>& output);
