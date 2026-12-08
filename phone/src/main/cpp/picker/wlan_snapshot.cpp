#include "local_endpoint.h"
#include <arpa/inet.h>
#include <cstring>
#include <network/netmanager/net_connection.h>
#include <vector>

namespace dshm::local_endpoint {
// Only OS-owned IPv4 addresses of the current default, Wi-Fi-only network.
// Neither JS nor the discovery payload supplies the interface allowlist.
Selection selectOnCurrentWifi(const std::vector<Candidate>& rows) {
  constexpr Selection unavailable{Status::none, {0,0}};
  NetConn_NetHandle before{}, after{};
  NetConn_NetCapabilities caps{};
  if (OH_NetConn_GetDefaultNet(&before) || OH_NetConn_GetNetCapabilities(&before,&caps) ||
      caps.bearerTypesSize != 1 || caps.bearerTypes[0] != NETCONN_BEARER_WIFI) return unavailable;
  NetConn_ConnectionProperties prop{};
  if (OH_NetConn_GetConnectionProperties(&before,&prop) || prop.netAddrListSize < 1 ||
      prop.netAddrListSize > NETCONN_MAX_ADDR_SIZE) return unavailable;
  std::vector<uint32_t> owned;
  for (int i=0;i<prop.netAddrListSize;++i) {
    const auto& a=prop.netAddrList[i]; in_addr ip{};
    if (std::memchr(a.address,0,sizeof(a.address)) && inet_pton(AF_INET,a.address,&ip)==1)
      owned.push_back(ntohl(ip.s_addr));
  }
  if (OH_NetConn_GetDefaultNet(&after) || after.netId!=before.netId) return unavailable;
  return select(rows,owned);
}
}
