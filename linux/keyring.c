// Secret Service adapter for BloodBar's single saved-keys book.
// Don't use secret_password_lookup_sync: it may unlock the collection while polling.
#include <stdbool.h>
#include <stdint.h>
#ifndef __GLIBC__
// The static build for Alpine and other musl systems. libsecret cannot be part of a static program.
bool bb_has_keyring(void) { return false; }
int64_t bb_keys_read(bool prompt, uint8_t *out, uint64_t capacity) {
    (void)prompt; (void)out; (void)capacity;
    return -1;
}
bool bb_keys_store(const uint8_t *bytes, uint64_t size, bool create) {
    (void)bytes; (void)size; (void)create;
    return false;
}
#else
#include <libsecret/secret.h>
#include <string.h>

bool bb_has_keyring(void) { return true; }

static const SecretSchema schema = {
    "sh.edl.bloodbar.SavedKeys", SECRET_SCHEMA_NONE,
    {{"application", SECRET_SCHEMA_ATTRIBUTE_STRING}, {NULL, 0}}
};

static GList *find_book(SecretService *service, bool prompt, GError **error) {
    GHashTable *attributes = secret_attributes_build(&schema, "application", "BloodBar", NULL);
    SecretSearchFlags flags = SECRET_SEARCH_ALL | SECRET_SEARCH_LOAD_SECRETS;
    if (prompt) flags |= SECRET_SEARCH_UNLOCK;
    GList *matches = secret_service_search_sync(service, &schema, attributes, flags, NULL, error);
    g_hash_table_unref(attributes);
    return matches;
}

// Returns a byte count, -1 if missing, -2 if locked, -3 on error or ambiguous data.
int64_t bb_keys_read(bool prompt, uint8_t *out, uint64_t capacity) {
    if (!g_getenv("DBUS_SESSION_BUS_ADDRESS") && !g_getenv("XDG_RUNTIME_DIR")) return -3;
    g_autoptr(GError) error = NULL;
    g_autoptr(SecretService) service = secret_service_get_sync(SECRET_SERVICE_NONE, NULL, &error);
    if (!service) return -3;
    GList *matches = find_book(service, prompt, &error);
    if (!matches) return error ? -3 : -1;
    int64_t result = -3;
    if (!matches->next) {
        SecretItem *item = matches->data;
        if (secret_item_get_locked(item)) result = -2;
        else {
            g_autoptr(SecretValue) value = secret_item_get_secret(item);
            gsize size = 0;
            const char *data = value ? secret_value_get(value, &size) : NULL;
            if (data && size > 0 && size <= capacity) {
                memcpy(out, data, size);
                result = (int64_t)size;
            }
        }
    }
    g_list_free_full(matches, g_object_unref);
    return result;
}

bool bb_keys_store(const uint8_t *bytes, uint64_t size, bool create) {
    g_autoptr(GError) error = NULL;
    g_autoptr(SecretService) service = secret_service_get_sync(SECRET_SERVICE_NONE, NULL, &error);
    if (!service) return false;
    GList *matches = find_book(service, false, &error);
    g_autoptr(SecretValue) value = secret_value_new((const char *)bytes, size, "text/plain");
    bool ok = false;
    if (!error && !matches && create) {
        g_autoptr(SecretCollection) collection = secret_collection_for_alias_sync(
            service, SECRET_COLLECTION_DEFAULT, SECRET_COLLECTION_NONE, NULL, &error);
        if (!collection || secret_collection_get_locked(collection)) return false;
        g_autoptr(GHashTable) attrs = secret_attributes_build(&schema, "application", "BloodBar", NULL);
        g_autoptr(SecretItem) item = secret_item_create_sync(collection, &schema, attrs,
            "BloodBar · Saved keys", value, SECRET_ITEM_CREATE_NONE, NULL, &error);
        ok = item != NULL;
    } else if (!error && matches && !matches->next && !create && !secret_item_get_locked(matches->data)) {
        ok = secret_item_set_secret_sync(matches->data, value, NULL, &error);
    }
    g_list_free_full(matches, g_object_unref);
    return ok;
}
#endif
