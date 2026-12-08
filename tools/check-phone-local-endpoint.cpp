#include "../phone/src/main/cpp/picker/local_endpoint.h"
#include <array>
using namespace dshm::local_endpoint;
constexpr uint32_t local = 0xc0000201, peer = 0xc0000202;
constexpr std::array<uint32_t,1> owned{local};
template<class... T> constexpr Selection pick(T... rows) {
  return select(std::array<Candidate,sizeof...(T)>{rows...}, owned);
}
static_assert(pick().status == Status::none);
static_assert(pick(Candidate{peer,1000}).status == Status::none);
static_assert(pick(Candidate{local,0},Candidate{local,65536}).status == Status::none);
static_assert(pick(Candidate{peer,500},Candidate{local,501}).candidate.port == 501);
static_assert(pick(Candidate{local,501},Candidate{local,501}).status == Status::unique);
static_assert(pick(Candidate{local,501},Candidate{local,502}).status == Status::ambiguous);
static_assert(pick(Candidate{local,501},Candidate{local,502}).candidate.port == 0);
static_assert(!unicast(0xffffffff) && !unicast(0xe0000001) && !unicast(0x7f000001));
static_assert(select(std::array<Candidate,1>{{{local,501}}}, std::array<uint32_t,0>{}).status == Status::none);
