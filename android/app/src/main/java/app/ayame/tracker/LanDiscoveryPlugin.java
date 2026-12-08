package app.ayame.tracker;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Finds the paired computer on the Wi-Fi when its address has changed: sends
 * "ayame-find:<hint>" as a UDP broadcast to the sync port and waits for
 * "ayame-here:<port>" (desktop/discovery.go). The web app can't send UDP.
 */
@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    @PluginMethod
    public void find(PluginCall call) {
        String hint = call.getString("hint", "");
        int port = call.getInt("port", 47821);
        int timeoutMs = Math.min(call.getInt("timeoutMs", 2500), 10000);
        if (!hint.matches("[0-9a-f]{16}") || port < 1 || port > 65535) {
            call.reject("Invalid request.");
            return;
        }
        new Thread(() -> {
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                socket.setSoTimeout(timeoutMs);
                byte[] probe = ("ayame-find:" + hint).getBytes(StandardCharsets.US_ASCII);
                for (InetAddress target : broadcastAddresses()) {
                    try {
                        socket.send(new DatagramPacket(probe, probe.length, target, port));
                    } catch (Exception ignored) {
                        // try the other addresses
                    }
                }
                byte[] buf = new byte[64];
                long deadline = System.currentTimeMillis() + timeoutMs;
                while (System.currentTimeMillis() < deadline) {
                    DatagramPacket packet = new DatagramPacket(buf, buf.length);
                    try {
                        socket.receive(packet);
                    } catch (SocketTimeoutException e) {
                        break;
                    }
                    String msg = new String(packet.getData(), 0, packet.getLength(), StandardCharsets.US_ASCII).trim();
                    if (!msg.startsWith("ayame-here:")) continue;
                    int found;
                    try {
                        found = Integer.parseInt(msg.substring("ayame-here:".length()));
                    } catch (NumberFormatException e) {
                        continue;
                    }
                    if (found < 1 || found > 65535 || !(packet.getAddress() instanceof Inet4Address)) continue;
                    JSObject out = new JSObject();
                    out.put("host", packet.getAddress().getHostAddress());
                    out.put("port", found);
                    call.resolve(out);
                    return;
                }
                call.reject("Your computer didn't answer on this Wi-Fi.", "NOT_FOUND");
            } catch (Exception e) {
                call.reject("Couldn't look for your computer: " + e.getMessage(), "FAILED", e);
            }
        }).start();
    }

    /** The Wi-Fi's own broadcast address (from its prefix), then the general one. */
    private Set<InetAddress> broadcastAddresses() throws Exception {
        Set<InetAddress> out = new LinkedHashSet<>();
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        Network network = cm != null ? cm.getActiveNetwork() : null;
        LinkProperties props = network != null ? cm.getLinkProperties(network) : null;
        if (props != null) {
            for (LinkAddress link : props.getLinkAddresses()) {
                if (!(link.getAddress() instanceof Inet4Address)) continue;
                byte[] ip = link.getAddress().getAddress();
                int prefix = link.getPrefixLength();
                int value = ((ip[0] & 0xff) << 24) | ((ip[1] & 0xff) << 16) | ((ip[2] & 0xff) << 8) | (ip[3] & 0xff);
                int mask = prefix == 0 ? 0 : -1 << (32 - prefix);
                int broadcast = value | ~mask;
                out.add(InetAddress.getByAddress(new byte[] {
                    (byte) (broadcast >>> 24), (byte) (broadcast >>> 16), (byte) (broadcast >>> 8), (byte) broadcast,
                }));
            }
        }
        out.add(InetAddress.getByName("255.255.255.255"));
        return out;
    }
}
