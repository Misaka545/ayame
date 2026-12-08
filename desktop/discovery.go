package main

// Lets paired phones find this computer again when its address on the
// network changes (a new DHCP lease, another router). A phone that can't
// reach the saved address broadcasts a UDP probe on the sync port; this
// computer answers with the port it syncs on, and the phone takes the address
// the answer came from.
//
// The probe carries a hint derived from the pairing token, and only a probe
// with this computer's hint gets an answer, so the computer stays silent to
// devices that were never paired with it. The hint reveals nothing about the
// token, and syncing still needs the token itself.

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net"
	"strings"
)

const (
	probePrefix  = "ayame-find:"
	answerPrefix = "ayame-here:"
)

// discoveryHint is what a paired phone puts in its probe: the first 16 hex
// characters of SHA-256("ayame-discover:" + token).
func discoveryHint(token string) string {
	sum := sha256.Sum256([]byte("ayame-discover:" + token))
	return hex.EncodeToString(sum[:])[:16]
}

// answerProbe returns the reply to a probe, or nil to stay silent.
func answerProbe(packet []byte, token string, port int) []byte {
	msg := strings.TrimSpace(string(packet))
	if !strings.HasPrefix(msg, probePrefix) || strings.TrimPrefix(msg, probePrefix) != discoveryHint(token) {
		return nil
	}
	return []byte(fmt.Sprintf("%s%d", answerPrefix, port))
}

// serveDiscovery answers probes on conn until it is closed.
func (h *SyncHost) serveDiscovery(conn net.PacketConn) {
	buf := make([]byte, 128)
	for {
		n, from, err := conn.ReadFrom(buf)
		if err != nil {
			return // closed by Stop
		}
		h.mu.Lock()
		token, port := h.cfg.Token, h.port
		h.mu.Unlock()
		if reply := answerProbe(buf[:n], token, port); reply != nil {
			_, _ = conn.WriteTo(reply, from)
		}
	}
}
