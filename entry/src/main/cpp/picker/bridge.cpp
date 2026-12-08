#include <napi/native_api.h>
#include <new>
#include <arpa/inet.h>
#include <cerrno>
#include <fcntl.h>
#include <poll.h>
#include <unistd.h>
#include <cmath>
// Connectivity only. Fixed loopback, no payload or debug commands.
static int loopbackPort(int port) {
  int fd=socket(AF_INET,SOCK_STREAM,0); if(fd<0) return errno;
  int rc=0; sockaddr_in addr{}; addr.sin_family=AF_INET;
  addr.sin_port=htons(port); addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
  if(fcntl(fd,F_SETFL,O_NONBLOCK)<0) rc=errno;
  else if(connect(fd,reinterpret_cast<sockaddr*>(&addr),sizeof(addr))<0) {
    rc=errno;
    if(rc==EINPROGRESS) { pollfd p{fd,POLLOUT,0}; int n=poll(&p,1,3000);
      if(n<=0) rc=n==0?ETIMEDOUT:errno;
      else { socklen_t len=sizeof(rc); if(getsockopt(fd,SOL_SOCKET,SO_ERROR,&rc,&len)<0) rc=errno; }
    }
  }
  close(fd); return rc;
}
extern "C" int DshmPhonePickerStatus(int*);
extern "C" int DshmPhoneDiscoverDebug(int*);
namespace {
struct Job { napi_deferred done{}; napi_async_work work{}; int stage{-1}, error{}, port{}, mode{}; };
void run(napi_env, void* data) { auto* j = static_cast<Job*>(data);
  if (j->mode == 2) j->stage = DshmPhoneDiscoverDebug(&j->error);
  else if (j->port) { j->error=loopbackPort(j->port); j->stage=j->error?21:20; }
  else j->stage = DshmPhonePickerStatus(&j->error); }
void complete(napi_env e, napi_status s, void* data) {
  auto* j = static_cast<Job*>(data); napi_value obj, stage, err;
  if (s == napi_ok && napi_create_object(e,&obj)==napi_ok && napi_create_int32(e,j->stage,&stage)==napi_ok && napi_create_int32(e,j->error,&err)==napi_ok && napi_set_named_property(e,obj,"stage",stage)==napi_ok && napi_set_named_property(e,obj,"sdkError",err)==napi_ok) napi_resolve_deferred(e,j->done,obj);
  else { napi_value msg; napi_create_string_utf8(e,"picker worker failed",NAPI_AUTO_LENGTH,&msg); napi_reject_deferred(e,j->done,msg); }
  napi_delete_async_work(e,j->work); delete j;
}
napi_value queue(napi_env e,int port,int mode=0) {
  auto* j = new(std::nothrow) Job; if(j) { j->port=port; j->mode=mode; } napi_value promise,name;
  if (!j || napi_create_promise(e,&j->done,&promise)!=napi_ok) { delete j; napi_throw_error(e,nullptr,"picker init failed"); return nullptr; }
  if (napi_create_string_utf8(e,"phonePicker",NAPI_AUTO_LENGTH,&name)!=napi_ok || napi_create_async_work(e,nullptr,name,run,complete,j,&j->work)!=napi_ok || napi_queue_async_work(e,j->work)!=napi_ok) {
    napi_value msg; napi_create_string_utf8(e,"picker queue failed",NAPI_AUTO_LENGTH,&msg); napi_reject_deferred(e,j->done,msg); if(j->work) napi_delete_async_work(e,j->work); delete j;
  } return promise;
}
napi_value test(napi_env e,napi_callback_info) { return queue(e,0); }
napi_value testPort(napi_env e,napi_callback_info info) { size_t argc=1; napi_value arg; double port=0;
  if(napi_get_cb_info(e,info,&argc,&arg,nullptr,nullptr)!=napi_ok || argc!=1 || napi_get_value_double(e,arg,&port)!=napi_ok || !std::isfinite(port) || port!=std::floor(port) || port<1 || port>65535) { napi_throw_range_error(e,nullptr,"Invalid port"); return nullptr; }
  return queue(e,static_cast<int>(port)); }
napi_value discover(napi_env e,napi_callback_info) { return queue(e,0,2); }
napi_value init(napi_env e,napi_value exports) { napi_property_descriptor p[]={{"testPicker",nullptr,test,nullptr,nullptr,nullptr,napi_default,nullptr},{"testLocalPort",nullptr,testPort,nullptr,nullptr,nullptr,napi_default,nullptr},{"discoverLocalDebug",nullptr,discover,nullptr,nullptr,nullptr,napi_default,nullptr}}; napi_define_properties(e,exports,3,p); return exports; }
napi_module module={1,0,nullptr,init,"dshmpicker",nullptr,{nullptr}};
}
extern "C" __attribute__((constructor)) void registerPicker() { napi_module_register(&module); }
