#include <arpa/inet.h>
#include <cerrno>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fcntl.h>
#include <ifaddrs.h>
#include <net/if.h>
#include <poll.h>
#include <signal.h>
#include <string>
#include <sys/socket.h>
#include <sys/wait.h>
#include <unistd.h>

namespace {
// The debug service announces itself with "<magic>-<port>" on UDP 8710.
// Only loopback is queried, so a reply cannot come from another handset.
// This returns an endpoint only; it performs no authentication.
constexpr int kAnnouncePort = 8710;
constexpr const char* kMagic = "OHOS HDC";
constexpr int kWaitMs = 600;
// hdcd runs as the shell uid and listens on a random TCP port that changes
// whenever wireless debugging is toggled. /proc/net/tcp is world-readable, so
// the app can locate that listener without any system-only API.
constexpr unsigned kHdcdUid = 2000;

int probePort(int port);

// Preferred source: run the system toybox `netstat` and parse loopback/any
// listeners. App domains are denied /proc/net/tcp, but toybox is executable
// and reports the table (verified on device: 0.0.0.0:45595 LISTEN). hdcd is
// the listener bound to 0.0.0.0; the remaining candidates are TCP-probed.
// Returns 0 and writes the port, 1 for "no candidate", negative on local error.
int discoverViaToybox(int* outPort) {
  *outPort = 0;
  int fds[2];
  if (pipe(fds) != 0) return -errno;
  pid_t pid = fork();
  if (pid < 0) {
    int e = errno;
    close(fds[0]);
    close(fds[1]);
    return -e;
  }
  if (pid == 0) {
    close(fds[0]);
    dup2(fds[1], STDOUT_FILENO);
    close(fds[1]);
    execl("/bin/toybox", "toybox", "netstat", "-lnt", static_cast<char*>(nullptr));
    execl("/system/bin/toybox", "toybox", "netstat", "-lnt", static_cast<char*>(nullptr));
    execlp("toybox", "toybox", "netstat", "-lnt", static_cast<char*>(nullptr));
    _exit(127);
  }
  close(fds[1]);
  std::string out;
  char chunk[2048];
  int remainingMs = 1200;
  while (remainingMs > 0) {
    pollfd p{fds[0], POLLIN, 0};
    int n = poll(&p, 1, remainingMs);
    if (n <= 0) break;
    ssize_t got = read(fds[0], chunk, sizeof(chunk));
    if (got <= 0) break;
    out.append(chunk, static_cast<size_t>(got));
    if (out.size() > 65536) break;
    remainingMs = 200;  // keep draining promptly once data flows
  }
  close(fds[0]);
  int status = 0;
  if (waitpid(pid, &status, WNOHANG) == 0) {
    kill(pid, SIGKILL);
    waitpid(pid, &status, 0);
  }

  int result = 1;
  size_t pos = 0;
  while (pos < out.size()) {
    size_t end = out.find('\n', pos);
    std::string line = out.substr(pos, end == std::string::npos ? std::string::npos : end - pos);
    pos = end == std::string::npos ? out.size() : end + 1;
    if (line.find("LISTEN") == std::string::npos) continue;
    char proto[16] = {0};
    char local[96] = {0};
    char remote[96] = {0};
    char state[24] = {0};
    int recvQ = 0;
    int sendQ = 0;
    // tcp 0 0 0.0.0.0:45595 0.0.0.0:* LISTEN
    if (std::sscanf(line.c_str(), "%15s %d %d %95s %95s %23s",
                    proto, &recvQ, &sendQ, local, remote, state) != 6) {
      continue;
    }
    (void)recvQ;
    (void)sendQ;
    if (std::strcmp(proto, "tcp") != 0 && std::strcmp(proto, "tcp6") != 0) continue;
    if (std::strcmp(state, "LISTEN") != 0) continue;
    if (std::strncmp(local, "0.0.0.0:", 8) != 0) continue;
    int port = std::atoi(local + 8);
    if (port < 1 || port > 65535) continue;
    if (probePort(port) != 0) continue;
    *outPort = port;
    result = 0;
    break;
  }
  return result;
}

// Read a procfs TCP table and TCP-probe loopback listeners owned by hdcd's uid.
// Several paths are tried because an app domain may be denied /proc/net/tcp
// while its own /proc/self/net/tcp carries a different SELinux label.
// Returns 0 and writes the first connectable port; negative is a local error.
int discoverViaProc(int* outPort) {
  static const char* const kPaths[] = {
    "/proc/self/net/tcp",
    "/proc/thread-self/net/tcp",
    "/proc/net/tcp",
  };
  *outPort = 0;
  int openError = 0;
  bool opened = false;
  for (const char* path : kPaths) {
    FILE* f = std::fopen(path, "r");
    if (f == nullptr) {
      openError = errno;
      continue;
    }
    opened = true;
    char line[512];
    if (std::fgets(line, sizeof(line), f) == nullptr) { std::fclose(f); continue; }
    int result = 1;  // no candidate found in this table
    while (std::fgets(line, sizeof(line), f) != nullptr) {
      unsigned localAddr = 0;
      unsigned localPort = 0;
      unsigned remoteAddr = 0;
      unsigned remotePort = 0;
      unsigned state = 0;
      unsigned uid = 0;
      // Columns: sl local rem st tx_queue:rx_queue tr:tm->when retrnsmt uid timeout inode ...
      if (std::sscanf(line, "%*s %X:%X %X:%X %X %*s %*s %*s %u",
                      &localAddr, &localPort, &remoteAddr, &remotePort, &state, &uid) != 6) {
        continue;
      }
      (void)remoteAddr;
      (void)remotePort;
      if (state != 0x0A || uid != kHdcdUid || localPort == 0) continue;
      // 00000000 = any address, 0100007F = 127.0.0.1.
      if (localAddr != 0x00000000u && localAddr != 0x0100007Fu) continue;
      if (probePort(static_cast<int>(localPort)) != 0) continue;
      *outPort = static_cast<int>(localPort);
      result = 0;
      break;
    }
    std::fclose(f);
    if (result == 0) return 0;
  }
  if (!opened) return openError != 0 ? -openError : -EACCES;
  return 1;
}

// Parse "<magic>-<port>" from a UDP reply.
bool parseAnnounce(const char* buf, int len, int* outPort) {
  if (len <= 0) return false;
  const char* dash = nullptr;
  for (int i = 0; i < len; ++i) {
    if (buf[i] == '-') dash = buf + i;
  }
  if (dash == nullptr) return false;
  const size_t magicLen = std::strlen(kMagic);
  if (static_cast<size_t>(dash - buf) != magicLen) return false;
  if (std::strncmp(buf, kMagic, magicLen) != 0) return false;
  int value = 0;
  const char* end = buf + len;
  for (const char* c = dash + 1; c < end; ++c) {
    if (*c < '0' || *c > '9') return false;
    value = value * 10 + (*c - '0');
    if (value > 65535) return false;
  }
  if (value < 1) return false;
  *outPort = value;
  return true;
}

// hdcd replies to <request-source-ip>:8710, not to the ephemeral source port
// (see daemon_tcp.cpp TransmitConfig). The probe must therefore bind port 8710
// on a local non-loopback address, then send to loopback/broadcast; the reply
// arrives on that same socket.
struct LanAddr {
  uint32_t ip;
  uint32_t mask;
};

int collectLanAddresses(LanAddr* out, int max) {
  struct ifaddrs* ifs = nullptr;
  if (getifaddrs(&ifs) != 0) return 0;
  int count = 0;
  for (struct ifaddrs* it = ifs; it != nullptr && count < max; it = it->ifa_next) {
    if (it->ifa_addr == nullptr || it->ifa_addr->sa_family != AF_INET) continue;
    if ((it->ifa_flags & IFF_UP) == 0 || (it->ifa_flags & IFF_LOOPBACK) != 0) continue;
    const auto* addr = reinterpret_cast<const sockaddr_in*>(it->ifa_addr);
    if (addr->sin_addr.s_addr == 0) continue;
    uint32_t mask = 0;
    if (it->ifa_netmask != nullptr) {
      mask = reinterpret_cast<const sockaddr_in*>(it->ifa_netmask)->sin_addr.s_addr;
    }
    out[count].ip = addr->sin_addr.s_addr;
    out[count].mask = mask;
    ++count;
  }
  freeifaddrs(ifs);
  return count;
}

bool tryReceiveAnnounce(int fd, int* outPort) {
  pollfd p{fd, POLLIN, 0};
  int n = poll(&p, 1, kWaitMs);
  if (n <= 0) return false;
  char buf[128]{};
  sockaddr_in from{};
  socklen_t fromLen = sizeof(from);
  ssize_t got = recvfrom(fd, buf, sizeof(buf), 0,
                         reinterpret_cast<sockaddr*>(&from), &fromLen);
  if (got <= 0) return false;
  return parseAnnounce(buf, static_cast<int>(got), outPort);
}

void sendProbeTo(int fd, uint32_t address) {
  sockaddr_in to{};
  to.sin_family = AF_INET;
  to.sin_port = htons(kAnnouncePort);
  to.sin_addr.s_addr = address;
  sendto(fd, kMagic, std::strlen(kMagic), 0,
         reinterpret_cast<sockaddr*>(&to), sizeof(to));
}

// Returns 0 on success and writes the announced TCP port. Negative values are
// local error codes and never reach the caller as a usable endpoint.
int query(int* outPort) {
  *outPort = 0;
  LanAddr lans[8];
  int lanCount = collectLanAddresses(lans, 8);
  if (lanCount <= 0) {
    // No LAN address (e.g. airplane mode): try the wildcard bind as a last resort.
    lans[0].ip = htonl(INADDR_ANY);
    lans[0].mask = 0;
    lanCount = 1;
  }
  int lastBindError = 0;
  for (int i = 0; i < lanCount; ++i) {
    int fd = socket(AF_INET, SOCK_DGRAM, 0);
    if (fd < 0) return -errno;
    int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
#ifdef SO_REUSEPORT
    setsockopt(fd, SOL_SOCKET, SO_REUSEPORT, &one, sizeof(one));
#endif
    setsockopt(fd, SOL_SOCKET, SO_BROADCAST, &one, sizeof(one));
    sockaddr_in local{};
    local.sin_family = AF_INET;
    local.sin_port = htons(kAnnouncePort);
    local.sin_addr.s_addr = lans[i].ip;
    if (bind(fd, reinterpret_cast<sockaddr*>(&local), sizeof(local)) != 0) {
      lastBindError = errno;
      close(fd);
      continue;
    }
    sendProbeTo(fd, htonl(INADDR_LOOPBACK));
    sendProbeTo(fd, htonl(INADDR_BROADCAST));
    if (lans[i].mask != 0) {
      uint32_t subnetBroadcast = lans[i].ip | ~lans[i].mask;
      if (subnetBroadcast != lans[i].ip) sendProbeTo(fd, subnetBroadcast);
    }
    if (tryReceiveAnnounce(fd, outPort)) {
      close(fd);
      return 0;
    }
    close(fd);
  }
  if (lastBindError != 0) return -lastBindError;
  return 1;  // bound, sent, but nothing answered
}

// Non-blocking loopback TCP connect used to confirm a candidate listener.
// 0 means connectable, otherwise an errno-derived positive code.
int probePort(int port) {
  int fd = socket(AF_INET, SOCK_STREAM, 0);
  if (fd < 0) return errno == 0 ? 1 : errno;
  sockaddr_in to{};
  to.sin_family = AF_INET;
  to.sin_port = htons(static_cast<uint16_t>(port));
  to.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
  int rc = 0;
  if (fcntl(fd, F_SETFL, O_NONBLOCK) < 0) {
    rc = errno;
  } else if (connect(fd, reinterpret_cast<sockaddr*>(&to), sizeof(to)) < 0) {
    rc = errno;
    if (rc == EINPROGRESS) {
      pollfd p{fd, POLLOUT, 0};
      int n = poll(&p, 1, 300);
      if (n <= 0) {
        rc = n == 0 ? ETIMEDOUT : errno;
      } else {
        socklen_t len = sizeof(rc);
        if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &rc, &len) < 0) rc = errno;
      }
    }
  }
  close(fd);
  return rc;
}
}  // namespace

// stage 30 = endpoint found (code carries the port), 31 = nothing answered,
// 32 = answered with something unusable, 33 = local socket error.
// No credential is read or written.
extern "C" int DshmPhoneDiscoverDebug(int* sdkError) {
  int port = 0;
  // 1) toybox netstat (works although app domains cannot open /proc/net/tcp)
  int toyboxRc = discoverViaToybox(&port);
  if (toyboxRc == 0) { *sdkError = port; return 30; }
  // 2) procfs tables (may be denied; kept as a fallback for other builds)
  int procRc = discoverViaProc(&port);
  if (procRc == 0) { *sdkError = port; return 30; }
  // 3) legacy UDP announce on 8710 (no reply on current devices, but harmless)
  int rc = query(&port);
  if (rc == 0) { *sdkError = port; return 30; }
  if (rc > 0) {
    if (toyboxRc < 0 || procRc < 0) {
      *sdkError = toyboxRc < 0 ? -toyboxRc : -procRc;
      return 34;
    }
    *sdkError = rc;
    return rc == 1 ? 31 : 32;
  }
  *sdkError = -rc;
  return 33;
}
