#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* Success 1, admission contended 0, unavailable or invalid -1. */
enum DshAuthorityResult {
  DSH_AUTHORITY_UNAVAILABLE = -1,
  DSH_AUTHORITY_BUSY = 0,
  DSH_AUTHORITY_OK = 1,
};

enum { DSH_AUTHORITY_GENERATION_CAPACITY = 512 };
#define DSH_AUTHORITY_DISABLED_FILE ".dshm-home-authority-disabled-v1"


/* Initialize only after the caller proves migration quiescence and durable recovery.
 * An existing authority, including a dirty one, is never reset by initialization.
 */
int dsh_authority_initialize(const char* home);

/* Commit is 1 only after the covered writes have fully settled. 0 leaves the
 * durable dirty record and releases the lease. The result is 1 on disposal.
 */
int dsh_authority_writer_begin(const char* home, uint32_t* handle);
/* Start a normal Host write after durably disabling direct reads on the pinned base and home. */
int dsh_authority_writer_begin_without_direct_read(const char* home,
    const char* expected_home, uint32_t* handle);
int dsh_authority_writer_finish(uint32_t handle, int committed);

/* Unverified core writes cannot advance storage generations. Hold the publication
 * directory through the Host lifetime after retiring any previous receipt. */
int dsh_authority_unverified_host_begin(const char* home, uint32_t* handle);
void dsh_authority_unverified_host_finish(uint32_t handle);

/* Used by the in-environment ArkUI lease registry. Only the generation bytes
 * may cross environments. Empty expected selects the current clean generation.
 */
int dsh_authority_reader_begin(const char* home, const char* expected, char* generation,
    size_t generationCapacity, uint32_t* handle);
void dsh_authority_reader_finish(uint32_t handle);

#ifdef __cplusplus
}
#endif
