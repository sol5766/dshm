#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

enum { DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY = 69 };

/* Use the existing writer handle. Stage only settled B71 bytes. The supplied
 * digest is exactly 64 lowercase SHA-256 hex digits over the staged bytes.
 * The temporary argument is the single .<uuid>.tmp basename in storages.
 */
int dsh_authority_workspace_stage(uint32_t writer, const char* temporary, const char* settledSha256);

/* Call after the storage operation has synced both payload and parent.
 * A failure declines evidence only. Finish the ordinary writer as usual.
 */
int dsh_authority_workspace_complete(uint32_t writer);

/* Node supplies the exact current digest after WorkspaceRegistry validation.
 * The opaque proof contains no fd and is valid only for the captured batch.
 */
int dsh_authority_workspace_plan(const char* home, const char* validatedSha256,
    char* proof, size_t proofCapacity);
int dsh_authority_workspace_retire(const char* home, const char* validatedSha256,
    const char* proof, uint32_t* retired);

/* 1 success, 0 contended, -1 unavailable or stale. */
#ifdef __cplusplus
}
#endif
