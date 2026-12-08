package main

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	// syncProtocol 2: bodies are encrypted with a key derived from the
	// pairing token (synccrypto.go), and the token is never sent.
	syncProtocol    = 2
	defaultSyncPort = 47821
	maxSyncBody     = 256 << 20 // covers are stored inline, so allow large payloads
	syncTimeout     = 2 * time.Minute
)

// HostStatus is what the Profile screen shows: whether phones can connect and
// the details that go into the pairing QR code.
type HostStatus struct {
	Running   bool     `json:"running"`
	Port      int      `json:"port"`
	Token     string   `json:"token"`
	Addresses []string `json:"addresses"`
	LastError string   `json:"lastError"`
}

type hostConfig struct {
	Token string `json:"token"`
	Port  int    `json:"port"`
}

// SyncHost is a small HTTP server on the local network. It only checks the
// pairing token and relays the request body to the web app (via emit) and the
// answer back; all merging happens in the web app's sync engine.
type SyncHost struct {
	mu       sync.Mutex
	server   *http.Server
	probes   net.PacketConn // answers paired phones looking for this computer (discovery.go)
	port     int
	cfg      hostConfig
	cfgPath  string
	lastErr  string
	emit     func(id, body string)
	pending  sync.Map   // request id -> chan string
	syncLock sync.Mutex // one sync at a time keeps merges simple
	maxBody  int64      // request size limit (maxSyncBody; smaller in tests)
}

func NewSyncHost(cfgPath string, emit func(id, body string)) *SyncHost {
	h := &SyncHost{cfgPath: cfgPath, emit: emit, maxBody: maxSyncBody}
	h.loadConfig()
	return h
}

func (h *SyncHost) loadConfig() {
	if data, err := os.ReadFile(h.cfgPath); err == nil {
		_ = json.Unmarshal(data, &h.cfg)
	}
	if h.cfg.Port == 0 {
		h.cfg.Port = defaultSyncPort
	}
	if len(h.cfg.Token) < 16 {
		h.cfg.Token = newToken()
		_ = h.saveConfig()
	}
}

func (h *SyncHost) saveConfig() error {
	if err := os.MkdirAll(filepath.Dir(h.cfgPath), 0o700); err != nil {
		return err
	}
	data, _ := json.MarshalIndent(h.cfg, "", "  ")
	return os.WriteFile(h.cfgPath, data, 0o600)
}

func newToken() string {
	b := make([]byte, 18) // 144 bits, 24 url-safe characters
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// Start listens on the saved port (or the next free one nearby).
func (h *SyncHost) Start() (HostStatus, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.server != nil {
		return h.statusLocked(), nil
	}

	var ln net.Listener
	var err error
	for p := h.cfg.Port; p < h.cfg.Port+10; p++ {
		ln, err = net.Listen("tcp", fmt.Sprintf("0.0.0.0:%d", p))
		if err == nil {
			h.port = p
			break
		}
	}
	if err != nil {
		h.lastErr = "Could not open a network port: " + err.Error()
		return h.statusLocked(), errors.New(h.lastErr)
	}
	if h.port != h.cfg.Port {
		// Remember the port that worked so paired phones keep finding us.
		h.cfg.Port = h.port
		_ = h.saveConfig()
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ayame/ping", h.handlePing)
	mux.HandleFunc("/ayame/sync", h.handleSync)
	h.server = &http.Server{
		Handler:           withCORS(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}
	h.lastErr = ""
	srv := h.server
	// Discovery is a convenience: without it phones still sync at the saved
	// address, so a failure here isn't an error.
	if pc, err := net.ListenPacket("udp4", fmt.Sprintf("0.0.0.0:%d", h.port)); err == nil {
		h.probes = pc
		go h.serveDiscovery(pc)
	}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			h.mu.Lock()
			h.lastErr = err.Error()
			if h.server == srv { // a Stop/Start may already have replaced it
				h.server = nil
			}
			h.mu.Unlock()
		}
	}()
	return h.statusLocked(), nil
}

func (h *SyncHost) Stop() {
	h.mu.Lock()
	srv := h.server
	probes := h.probes
	h.server = nil
	h.probes = nil
	h.mu.Unlock()
	if srv != nil {
		_ = srv.Close()
	}
	if probes != nil {
		_ = probes.Close()
	}
}

func (h *SyncHost) ResetToken() (HostStatus, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.cfg.Token = newToken()
	err := h.saveConfig()
	return h.statusLocked(), err
}

func (h *SyncHost) Status() HostStatus {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.statusLocked()
}

func (h *SyncHost) statusLocked() HostStatus {
	port := h.port
	if h.server == nil {
		port = h.cfg.Port
	}
	return HostStatus{
		Running:   h.server != nil,
		Port:      port,
		Token:     h.cfg.Token,
		Addresses: lanAddresses(),
		LastError: h.lastErr,
	}
}

// Respond is called (through the App binding) with the web app's JSON answer.
func (h *SyncHost) Respond(id string, response string) {
	if ch, ok := h.pending.LoadAndDelete(id); ok {
		ch.(chan string) <- response
	}
}

func (h *SyncHost) handlePing(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, fmt.Sprintf(`{"app":"ayame","protocol":%d}`, syncProtocol))
}

func (h *SyncHost) handleSync(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, `{"error":"POST only"}`)
		return
	}
	// Version 1 phones send the pairing code in the clear. Turn them away
	// with a reason instead of a confusing "invalid code".
	if strings.HasPrefix(r.Header.Get("Authorization"), "Bearer ") {
		writeJSON(w, http.StatusUpgradeRequired, `{"error":"Update Ayame on this phone to keep syncing with this computer."}`)
		return
	}
	h.mu.Lock()
	token := h.cfg.Token
	h.mu.Unlock()

	sealed, err := io.ReadAll(http.MaxBytesReader(w, r.Body, h.maxBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeJSON(w, http.StatusRequestEntityTooLarge, `{"error":"Too much to sync at once. Try removing some large custom covers."}`)
			return
		}
		writeJSON(w, http.StatusBadRequest, `{"error":"Could not read the request."}`)
		return
	}

	// Only someone with the pairing code can produce a message that decrypts.
	body, err := openEnvelope(token, sealed, aadRequest)
	if err != nil {
		time.Sleep(500 * time.Millisecond) // slow down guessing
		writeJSON(w, http.StatusUnauthorized, `{"error":"This pairing code is no longer valid. Scan the code on your computer again."}`)
		return
	}

	h.syncLock.Lock()
	defer h.syncLock.Unlock()

	id := requestID()
	ch := make(chan string, 1)
	h.pending.Store(id, ch)
	defer h.pending.Delete(id)
	h.emit(id, string(body))

	timer := time.NewTimer(syncTimeout)
	defer timer.Stop()
	select {
	case resp := <-ch:
		out, err := sealEnvelope(token, []byte(resp), aadResponse)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, `{"error":"Sync failed on the computer."}`)
			return
		}
		writeJSON(w, http.StatusOK, string(out))
	case <-timer.C:
		writeJSON(w, http.StatusGatewayTimeout, `{"error":"Ayame on the computer did not answer in time. Make sure it is open."}`)
	case <-r.Context().Done():
	}
}

func requestID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func writeJSON(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}

// The phone app (and the browser when testing) calls from another origin.
func withCORS(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Private-Network", "true")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// Adapters that phones on the home Wi-Fi can't reach through: VPNs and
// virtual switches. Their addresses are listed last.
var virtualAdapterHints = []string{
	"vethernet", "virtualbox", "vmware", "hyper-v", "wsl", "docker",
	"warp", "cloudflare", "tailscale", "zerotier", "wireguard", "openvpn",
	"tap-", "tun", "vpn", "loopback", "bluetooth",
}

func isVirtualAdapter(name string) bool {
	n := strings.ToLower(name)
	for _, hint := range virtualAdapterHints {
		if strings.Contains(n, hint) {
			return true
		}
	}
	return false
}

// addressRank orders candidates: real adapters before virtual/VPN ones, then
// typical home networks (192.168.x, 10.x, 172.16-31.x), then anything else.
func addressRank(ip net.IP, adapter string) int {
	rank := 0
	if isVirtualAdapter(adapter) {
		rank += 10
	}
	switch {
	case ip[0] == 192 && ip[1] == 168:
		rank += 0
	case ip[0] == 10:
		rank += 1
	case ip.IsPrivate():
		rank += 2
	default:
		rank += 3
	}
	return rank
}

// lanAddresses lists this computer's IPv4 addresses on active, non-loopback
// interfaces, best guess for "reachable from a phone on the same Wi-Fi" first.
func lanAddresses() []string {
	type candidate struct {
		ip   string
		rank int
	}
	var found []candidate
	ifaces, err := net.Interfaces()
	if err != nil {
		return nil
	}
	for _, iface := range ifaces {
		if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := iface.Addrs()
		for _, a := range addrs {
			ipnet, ok := a.(*net.IPNet)
			if !ok {
				continue
			}
			ip := ipnet.IP.To4()
			if ip == nil || ip.IsLinkLocalUnicast() {
				continue
			}
			found = append(found, candidate{ip.String(), addressRank(ip, iface.Name)})
		}
	}
	sort.SliceStable(found, func(i, j int) bool { return found[i].rank < found[j].rank })
	out := make([]string, 0, len(found))
	for _, c := range found {
		out = append(out, c.ip)
	}
	return out
}
