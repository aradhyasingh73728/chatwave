package com.chatwave.app;

import android.Manifest;
import android.content.ContentResolver;
import android.database.Cursor;
import android.provider.ContactsContract;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.LinkedHashMap;
import java.util.Map;

@CapacitorPlugin(
    name = "ContactsImport",
    permissions = {
        @Permission(
            alias = "contacts",
            strings = { Manifest.permission.READ_CONTACTS }
        )
    }
)
public class ContactsImportPlugin extends Plugin {

    @PluginMethod
    public void readDeviceContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermissionCallback");
            return;
        }
        resolveContactsList(call);
    }

    @PermissionCallback
    private void contactsPermissionCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            resolveContactsList(call);
        } else {
            call.reject("Contacts permission is required only to preview and select contacts for import.");
        }
    }

    private void resolveContactsList(PluginCall call) {
        try {
            ContentResolver resolver = getContext().getContentResolver();
            Cursor cursor = resolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[] {
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                null,
                null,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );

            Map<String, String> uniqueByPhone = new LinkedHashMap<>();
            if (cursor != null) {
                try {
                    int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                    int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                    while (cursor.moveToNext() && uniqueByPhone.size() < 500) {
                        String name = nameIdx >= 0 ? cursor.getString(nameIdx) : "";
                        String rawPhone = numIdx >= 0 ? cursor.getString(numIdx) : "";
                        if (rawPhone == null) continue;
                        String trimmedPhone = rawPhone.trim();
                        if (trimmedPhone.length() < 6) continue;
                        String dedupeKey = trimmedPhone.replaceAll("[^0-9+]", "");
                        if (dedupeKey.length() < 6) continue;
                        if (!uniqueByPhone.containsKey(dedupeKey)) {
                            uniqueByPhone.put(
                                dedupeKey,
                                name != null && !name.trim().isEmpty() ? name.trim() : trimmedPhone
                            );
                        }
                    }
                } finally {
                    cursor.close();
                }
            }

            JSArray list = new JSArray();
            for (Map.Entry<String, String> entry : uniqueByPhone.entrySet()) {
                JSObject item = new JSObject();
                item.put("phone", entry.getKey());
                item.put("name", entry.getValue());
                list.put(item);
            }

            JSObject result = new JSObject();
            result.put("contacts", list);
            call.resolve(result);
        } catch (SecurityException err) {
            call.reject("Contacts permission denied.", err);
        } catch (Throwable err) {
            call.reject("Unable to read device contacts.", new Exception(err));
        }
    }
}
