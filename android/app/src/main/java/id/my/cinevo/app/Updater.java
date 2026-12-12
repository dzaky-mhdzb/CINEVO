package id.my.cinevo.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.IntentSender;
import android.content.pm.PackageInstaller;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;

/**
 * The app isn't on the Play Store, so it updates itself: on launch it asks
 * the server for the newest APK's version (`/apk/version`), and when that is
 * newer it offers it. The APK streams straight into a system install session,
 * never through shared storage another app could write to. The session takes
 * only this app: the system checks the package name and the signing key, and
 * asks the person before installing anything.
 */
final class Updater {

    private static final String ACTION_STATUS = BuildConfig.APPLICATION_ID + ".INSTALL_STATUS";
    private static final String EXTRA_TOKEN = BuildConfig.APPLICATION_ID + ".TOKEN";
    /** Anything bigger isn't this app's APK. */
    private static final long MAX_APK = 100L * 1024 * 1024;

    private final Activity activity;
    private final Handler main = new Handler(Looper.getMainLooper());
    /**
     * Before Android 13 any app can send to a receiver: an install status
     * counts only with this, which only the system's copy of our intent has.
     */
    private final String token = UUID.randomUUID().toString();
    private BroadcastReceiver receiver;
    private boolean installing;
    private volatile boolean closed;

    Updater(Activity activity) {
        this.activity = activity;
    }

    void check() {
        new Thread(() -> {
            try {
                JSONObject latest = new JSONObject(fetch(BuildConfig.BASE_URL + "apk/version"));
                int code = latest.getInt("versionCode");
                String name = latest.optString("versionName", String.valueOf(code));
                if (code > BuildConfig.VERSION_CODE) {
                    main.post(() -> offer(name));
                }
            } catch (Exception e) {
                // Offline, or no APK published: nothing to offer.
            }
        }, "cinevo-update-check").start();
    }

    void close() {
        closed = true;
        if (receiver != null) {
            activity.unregisterReceiver(receiver);
            receiver = null;
        }
    }

    private static String fetch(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(10_000);
        connection.setReadTimeout(10_000);
        connection.setRequestProperty("accept", "application/json");
        try (InputStream in = connection.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int read;
            while ((read = in.read(buffer)) != -1 && out.size() < 64 * 1024) {
                out.write(buffer, 0, read);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        } finally {
            connection.disconnect();
        }
    }

    private void offer(String versionName) {
        if (closed || activity.isFinishing()) {
            return;
        }
        new AlertDialog.Builder(activity)
                .setTitle(R.string.update_title)
                .setMessage(activity.getString(R.string.update_body, versionName))
                .setPositiveButton(R.string.update_download, (dialog, which) -> download())
                .setNegativeButton(R.string.update_later, null)
                .show();
    }

    private void download() {
        if (installing) {
            return;
        }
        installing = true;
        listen();
        Toast.makeText(activity, R.string.update_downloading, Toast.LENGTH_LONG).show();
        new Thread(this::install, "cinevo-update").start();
    }

    /** Streams the APK into an install session and commits it: off the main thread. */
    private void install() {
        PackageInstaller installer = activity.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        // The system refuses an APK of any other app.
        params.setAppPackageName(activity.getPackageName());
        int sessionId = -1;
        HttpURLConnection connection = null;
        try {
            sessionId = installer.createSession(params);
            connection = (HttpURLConnection) new URL(BuildConfig.BASE_URL + "apk").openConnection();
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(30_000);
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) {
                throw new IOException("no APK: " + connection.getResponseCode());
            }
            long size = connection.getContentLengthLong();
            if (size > MAX_APK) {
                throw new IOException("too big: " + size);
            }
            try (PackageInstaller.Session session = installer.openSession(sessionId)) {
                try (InputStream in = connection.getInputStream();
                        OutputStream out = session.openWrite("cinevo.apk", 0, size)) {
                    byte[] buffer = new byte[64 * 1024];
                    long total = 0;
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        total += read;
                        if (total > MAX_APK) {
                            throw new IOException("too big");
                        }
                        out.write(buffer, 0, read);
                    }
                    session.fsync(out);
                }
                if (closed) {
                    throw new IOException("app closed");
                }
                session.commit(statusSender(sessionId));
            }
        } catch (IOException | RuntimeException e) {
            if (sessionId != -1) {
                try {
                    installer.abandonSession(sessionId);
                } catch (RuntimeException ignored) {
                    // Already gone.
                }
            }
            main.post(this::failed);
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    /** Where the system reports the install: back to this app only. */
    private IntentSender statusSender(int sessionId) {
        Intent status = new Intent(ACTION_STATUS)
                .setPackage(activity.getPackageName())
                .putExtra(EXTRA_TOKEN, token);
        // Mutable: the system adds the outcome to it.
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getBroadcast(activity, sessionId, status, flags).getIntentSender();
    }

    private void listen() {
        if (receiver != null) {
            return;
        }
        receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!token.equals(intent.getStringExtra(EXTRA_TOKEN))) {
                    return;
                }
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    confirm(intent);
                    return;
                }
                // Installed, the system restarts the app itself; cancelled, nothing to say.
                if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                    installing = false;
                } else {
                    failed();
                }
            }
        };
        IntentFilter filter = new IntentFilter(ACTION_STATUS);
        if (Build.VERSION.SDK_INT >= 33) {
            activity.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerBefore13(filter);
        }
    }

    // Before Android 13 there are no export flags: the token stands in.
    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    private void registerBefore13(IntentFilter filter) {
        activity.registerReceiver(receiver, filter);
    }

    /** The system's own "install this update?" screen, which the session asks for. */
    @SuppressWarnings("deprecation")
    private void confirm(Intent status) {
        Intent ask = Build.VERSION.SDK_INT >= 33
                ? status.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                : status.getParcelableExtra(Intent.EXTRA_INTENT);
        if (ask == null) {
            failed();
            return;
        }
        try {
            activity.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (RuntimeException e) {
            failed();
        }
    }

    private void failed() {
        installing = false;
        if (!closed) {
            Toast.makeText(activity, R.string.update_failed, Toast.LENGTH_LONG).show();
        }
    }
}
