#include "DshAuthority.h"
#include "DshWorkspaceRecovery.h"

#include <node_api.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define STORAGE_HOME_LIMIT 4096

typedef struct held_write {
  uint32_t id;
  struct held_write *next;
} held_write;

typedef struct authority_env {
  held_write *head;
  uint32_t unverified_host;
} authority_env;

static napi_value int_result(napi_env env, int32_t result) {
  napi_value value;
  return napi_create_int32(env, result, &value) == napi_ok ? value : NULL;
}

static napi_value bool_result(napi_env env, bool result) {
  napi_value value;
  return napi_get_boolean(env, result, &value) == napi_ok ? value : NULL;
}

static bool read_home(napi_env env, napi_value input, char home[STORAGE_HOME_LIMIT]) {
  size_t len;
  return napi_get_value_string_utf8(env, input, NULL, 0, &len) == napi_ok &&
    len > 1 && len < STORAGE_HOME_LIMIT &&
    napi_get_value_string_utf8(env, input, home, STORAGE_HOME_LIMIT, &len) == napi_ok &&
    home[0] == '/' && strlen(home) == len;
}

static napi_value initialize_authority(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg;
  char home[STORAGE_HOME_LIMIT];
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok ||
      argc != 1 || !read_home(env, arg, home)) {
    return int_result(env, -1);
  }
  return int_result(env, dsh_authority_initialize(home));
}

static bool bounded_text(napi_env env, napi_value input, char *text, size_t capacity);

static napi_value begin_write_with(napi_env env, napi_callback_info info, bool disarmed) {
  const size_t expected_argc = disarmed ? 2 : 1;
  size_t argc = expected_argc;
  napi_value args[2];
  void *opaque = NULL;
  char home[STORAGE_HOME_LIMIT];
  char expected[DSH_AUTHORITY_GENERATION_CAPACITY];
  if (napi_get_cb_info(env, info, &argc, args, NULL, &opaque) != napi_ok ||
      argc != expected_argc || opaque == NULL || !read_home(env, args[0], home) ||
      (disarmed && !bounded_text(env, args[1], expected, sizeof(expected)))) {
    return int_result(env, -1);
  }
  authority_env *state = opaque;
  held_write *record = malloc(sizeof(*record));
  if (record == NULL) return int_result(env, -1);

  const int status = disarmed ? dsh_authority_writer_begin_without_direct_read(home, expected, &record->id) :
      dsh_authority_writer_begin(home, &record->id);
  if (status <= 0) {
    free(record);
    return int_result(env, status);
  }

  napi_value value;
  if (napi_create_uint32(env, record->id, &value) != napi_ok) {
    (void)dsh_authority_writer_finish(record->id, 0);
    free(record);
    return NULL;
  }

  record->next = state->head;
  state->head = record;
  return value;
}

static napi_value begin_write(napi_env env, napi_callback_info info) {
  return begin_write_with(env, info, false);
}

static napi_value begin_write_without_direct(napi_env env, napi_callback_info info) {
  return begin_write_with(env, info, true);
}

static napi_value finish_write(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  void *opaque = NULL;
  double id;
  bool completed;
  if (napi_get_cb_info(env, info, &argc, args, NULL, &opaque) != napi_ok ||
      argc != 2 || opaque == NULL ||
      napi_get_value_double(env, args[0], &id) != napi_ok ||
      !(id >= 1 && id <= UINT32_MAX) || (double)(uint32_t)id != id ||
      napi_get_value_bool(env, args[1], &completed) != napi_ok) {
    return bool_result(env, false);
  }

  authority_env *state = opaque;
  held_write **record = &state->head;
  while (*record != NULL && (*record)->id != (uint32_t)id) {
    record = &(*record)->next;
  }
  if (*record == NULL) return bool_result(env, false);

  held_write *removed = *record;
  *record = removed->next;
  const int status = dsh_authority_writer_finish(removed->id, completed ? 1 : 0);
  free(removed);
  return bool_result(env, status == 1);
}

static napi_value hold_unverified_host(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg;
  void *opaque = NULL;
  char home[STORAGE_HOME_LIMIT];
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, &opaque) != napi_ok ||
      argc != 1 || opaque == NULL || !read_home(env, arg, home)) return int_result(env, -1);
  authority_env *state = opaque;
  if (state->unverified_host != 0) return int_result(env, -1);
  return int_result(env, dsh_authority_unverified_host_begin(home, &state->unverified_host));
}

static void close_authority_env(void *opaque) {
  authority_env *state = opaque;
  while (state->head != NULL) {
    held_write *record = state->head;
    state->head = record->next;
    (void)dsh_authority_writer_finish(record->id, 0);
    free(record);
  }
  if (state->unverified_host != 0) dsh_authority_unverified_host_finish(state->unverified_host);
  free(state);
}

static bool bounded_text(napi_env env, napi_value input, char *text, size_t capacity) {
  size_t length;
  return napi_get_value_string_utf8(env, input, NULL, 0, &length) == napi_ok &&
    length > 0 && length < capacity &&
    napi_get_value_string_utf8(env, input, text, capacity, &length) == napi_ok &&
    strlen(text) == length;
}

static bool owned_write_id(napi_env env, authority_env *state, napi_value value, uint32_t *id) {
  double number;
  if (state == NULL || napi_get_value_double(env, value, &number) != napi_ok ||
      !(number >= 1 && number <= UINT32_MAX) || (double)(uint32_t)number != number) return false;
  *id = (uint32_t)number;
  for (const held_write *record = state->head; record != NULL; record = record->next) {
    if (record->id == *id) return true;
  }
  return false;
}

static napi_value stage_workspace(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  void *opaque = NULL;
  uint32_t id;
  char temporary[256];
  char digest[65];
  if (napi_get_cb_info(env, info, &argc, args, NULL, &opaque) != napi_ok ||
      argc != 3 || !owned_write_id(env, opaque, args[0], &id) ||
      !bounded_text(env, args[1], temporary, sizeof(temporary)) ||
      !bounded_text(env, args[2], digest, sizeof(digest))) return bool_result(env, false);
  return bool_result(env, dsh_authority_workspace_stage(id, temporary, digest) == 1);
}

static napi_value complete_workspace(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value arg;
  void *opaque = NULL;
  uint32_t id;
  if (napi_get_cb_info(env, info, &argc, &arg, NULL, &opaque) != napi_ok ||
      argc != 1 || !owned_write_id(env, opaque, arg, &id)) return bool_result(env, false);
  return bool_result(env, dsh_authority_workspace_complete(id) == 1);
}

static napi_value plan_workspace_recovery(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value args[2];
  char home[STORAGE_HOME_LIMIT];
  char digest[65];
  char proof[DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY];
  napi_value value;
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) == napi_ok && argc == 2 &&
      read_home(env, args[0], home) && bounded_text(env, args[1], digest, sizeof(digest)) &&
      dsh_authority_workspace_plan(home, digest, proof, sizeof(proof)) == 1) {
    return napi_create_string_utf8(env, proof, NAPI_AUTO_LENGTH, &value) == napi_ok ? value : NULL;
  }
  return napi_get_undefined(env, &value) == napi_ok ? value : NULL;
}

static napi_value retire_workspace_recovery(napi_env env, napi_callback_info info) {
  size_t argc = 3;
  napi_value args[3];
  char home[STORAGE_HOME_LIMIT];
  char digest[65];
  char proof[DSH_AUTHORITY_WORKSPACE_PROOF_CAPACITY];
  uint32_t retired = 0;
  int status = -1;
  if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) == napi_ok && argc == 3 &&
      read_home(env, args[0], home) && bounded_text(env, args[1], digest, sizeof(digest)) &&
      bounded_text(env, args[2], proof, sizeof(proof))) {
    status = dsh_authority_workspace_retire(home, digest, proof, &retired);
  }
  napi_value result;
  napi_value status_value;
  napi_value count_value;
  if (napi_create_array_with_length(env, 2, &result) != napi_ok ||
      napi_create_int32(env, status, &status_value) != napi_ok ||
      napi_create_uint32(env, retired, &count_value) != napi_ok ||
      napi_set_element(env, result, 0, status_value) != napi_ok ||
      napi_set_element(env, result, 1, count_value) != napi_ok) return NULL;
  return result;
}

napi_status dshm_define_storage_authority(napi_env env, napi_value exports) {
  authority_env *state = calloc(1, sizeof(*state));
  if (state == NULL) return napi_generic_failure;

  napi_status status = napi_add_env_cleanup_hook(env, close_authority_env, state);
  if (status != napi_ok) {
    free(state);
    return status;
  }
  const napi_property_descriptor descriptors[] = {
    { .utf8name = "dshInitializeStorageAuthority", .method = initialize_authority, .data = state },
    { .utf8name = "dshHoldUnverifiedStorageHost", .method = hold_unverified_host, .data = state },
    { .utf8name = "dshBeginStorageWrite", .method = begin_write, .data = state },
    { .utf8name = "dshBeginStorageWriteWithoutDirectRead", .method = begin_write_without_direct, .data = state },
    { .utf8name = "dshFinishStorageWrite", .method = finish_write, .data = state },
    { .utf8name = "dshStageWorkspaceWrite", .method = stage_workspace, .data = state },
    { .utf8name = "dshCompleteWorkspaceWrite", .method = complete_workspace, .data = state },
    { .utf8name = "dshPlanWorkspaceRecovery", .method = plan_workspace_recovery, .data = state },
    { .utf8name = "dshRetireWorkspaceRecovery", .method = retire_workspace_recovery, .data = state },
  };
  return napi_define_properties(env, exports, sizeof(descriptors) / sizeof(descriptors[0]), descriptors);
}
