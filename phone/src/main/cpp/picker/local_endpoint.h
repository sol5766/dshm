#pragma once
#include <cstdint>
namespace dshm::local_endpoint {
// Inputs are host-order IPv4 addresses. Source comes from the OS socket,
// never an address string supplied in a discovery payload or by a plugin.
struct Candidate { uint32_t source; uint32_t port; };
enum class Status { none, unique, ambiguous };
struct Selection { Status status; Candidate candidate; };
constexpr bool unicast(uint32_t ip) {
  const unsigned prefix = ip >> 24;
  return prefix != 0 && prefix != 127 && prefix < 224;
}
// owned must be a fresh snapshot of UP WLAN interface addresses, not DNS
// results or a set supplied by a caller outside the trusted component.
template<class Candidates, class Addresses>
constexpr Selection select(const Candidates& rows, const Addresses& owned) {
  Selection result{Status::none, {0, 0}};
  for (const Candidate& row : rows) {
    if (!unicast(row.source) || !row.port || row.port > 65535) continue;
    bool matches = false;
    for (auto ip : owned) if (ip == row.source) matches = true;
    if (!matches) continue;
    if (result.status == Status::unique &&
        (row.source != result.candidate.source || row.port != result.candidate.port))
      return {Status::ambiguous, {0, 0}};
    result = {Status::unique, row};
  }
  return result;
}
} // namespace dshm::local_endpoint
