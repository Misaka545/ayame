package app.ayame.tracker;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Updates from a GitHub release: downloads the APK, checks it against the
 * SHA-256 that CI publishes next to it, and hands it to Android's installer,
 * which asks before installing. (Not for a Google Play build: Play doesn't
 * allow apps to install packages; docs/google-play.md.)
 */
@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {
    private static final String DOWNLOADS = "https://github.com/Misaka545/ayame/releases/download";
    private static final Pattern VERSION = Pattern.compile("^\\d+\\.\\d+\\.\\d+$");

    /** { version } → downloads, checks and opens the installer; progress as "progress" events { percent }. */
    @PluginMethod
    public void install(PluginCall call) {
        String version = call.getString("version", "");
        if (!VERSION.matcher(version).matches()) {
            call.reject("That isn't a version.");
            return;
        }
        // Android 8+ asks once whether Ayame may install apps
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
            call.reject("Allow Ayame to install updates, then try again.", "needs-permission");
            return;
        }
        String name = "Ayame-" + version + "-android.apk";
        String base = DOWNLOADS + "/v" + version + "/" + name;
        new Thread(() -> {
            try {
                String want = fetchChecksum(base + ".sha256");
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No room for the update.");
                // Older downloads aren't needed any more
                File[] old = dir.listFiles();
                if (old != null) for (File f : old) f.delete();
                File apk = new File(dir, name);
                download(base, apk, want);
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent install = new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(uri, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(install);
                call.resolve();
            } catch (Exception err) {
                call.reject(err.getMessage() != null ? err.getMessage() : "Couldn't download the update.");
            }
        }).start();
    }

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(address).openConnection();
        conn.setConnectTimeout(20_000);
        conn.setReadTimeout(30_000);
        conn.setInstanceFollowRedirects(true); // to GitHub's file host, also https
        conn.setRequestProperty("User-Agent", "Ayame");
        return conn;
    }

    /** The hex SHA-256 from a "<hex>  <file>" checksum file. */
    private static String fetchChecksum(String address) throws IOException {
        HttpURLConnection conn = open(address);
        try {
            if (conn.getResponseCode() != 200) throw new IOException("This release has no checksum.");
            try (BufferedReader in = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.US_ASCII))) {
                String line = in.readLine();
                String sum = line == null ? "" : line.trim().split("\\s+")[0].toLowerCase(Locale.ROOT);
                if (!sum.matches("[0-9a-f]{64}")) throw new IOException("The release's checksum is unreadable.");
                return sum;
            }
        } finally {
            conn.disconnect();
        }
    }

    /** Saves the file if its SHA-256 is `want`; otherwise leaves nothing behind. */
    private void download(String address, File target, String want) throws IOException {
        HttpURLConnection conn = open(address);
        File part = new File(target.getPath() + ".part");
        try {
            if (conn.getResponseCode() != 200) throw new IOException("Couldn't download the update (" + conn.getResponseCode() + ").");
            long total = conn.getContentLengthLong();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[64 * 1024];
                long done = 0;
                int last = -1;
                for (int n; (n = in.read(buf)) > 0; ) {
                    out.write(buf, 0, n);
                    digest.update(buf, 0, n);
                    done += n;
                    int percent = total > 0 ? (int) (done * 100 / total) : -1;
                    if (percent != last) {
                        last = percent;
                        JSObject progress = new JSObject();
                        progress.put("percent", percent);
                        notifyListeners("progress", progress);
                    }
                }
            }
            if (!toHex(digest.digest()).equals(want)) throw new IOException("The download doesn't match the release's checksum.");
            if (!part.renameTo(target)) throw new IOException("Couldn't save the update.");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException("Can't check the download on this phone.");
        } finally {
            conn.disconnect();
            part.delete();
        }
    }

    private static String toHex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(String.format(Locale.ROOT, "%02x", b));
        return out.toString();
    }
}
