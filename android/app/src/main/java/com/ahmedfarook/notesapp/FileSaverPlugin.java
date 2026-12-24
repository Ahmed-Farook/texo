package com.ahmedfarook.notesapp;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;

/** Saves an exported file where the reader chooses, with Android's own "Save to" screen. Needs no permission. */
@CapacitorPlugin(name = "FileSaver")
public class FileSaverPlugin extends Plugin {

    private static final String TAG = "FileSaver";

    /** Takes the name of a file in the app's cache, where the export was prepared. */
    @PluginMethod
    public void save(PluginCall call) {
        if (source(call) == null) {
            call.reject("Nothing to save");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType(call.getString("mimeType", "application/octet-stream"))
                .putExtra(Intent.EXTRA_TITLE, call.getString("name"));
        try {
            startActivityForResult(call, intent, "onPlaceChosen");
        } catch (ActivityNotFoundException e) {
            call.reject("This phone has no file picker", "UNAVAILABLE");
        }
    }

    private File source(PluginCall call) {
        String name = call.getString("name", "");
        File file = new File(getContext().getCacheDir(), name);
        return !name.isEmpty() && !name.contains("/") && file.isFile() ? file : null;
    }

    @ActivityCallback
    private void onPlaceChosen(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri place = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || place == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        new Thread(() -> {
            File file = source(call);
            try (InputStream in = new FileInputStream(file);
                 OutputStream out = getContext().getContentResolver().openOutputStream(place, "w")) {
                byte[] part = new byte[64 * 1024];
                int length;
                while ((length = in.read(part)) != -1) out.write(part, 0, length);
            } catch (Exception e) {
                Log.w(TAG, "Saving failed", e);
                // Don't leave half a file behind
                try {
                    DocumentsContract.deleteDocument(getContext().getContentResolver(), place);
                } catch (Exception ignored) {}
                call.reject("Couldn't save the file");
                return;
            }
            // The copy in the cache isn't needed any more, and holds the notes unencrypted
            if (!file.delete()) Log.w(TAG, "Couldn't delete the cached copy");
            call.resolve(new JSObject().put("saved", true));
        }).start();
    }
}
