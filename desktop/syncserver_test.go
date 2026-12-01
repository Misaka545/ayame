package main

import (
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestAddressRankPrefersHomeWiFi(t *testing.T) {
	wifi := addressRank(net.ParseIP("192.168.1.15").To4(), "Wi-Fi")
	warp := addressRank(net.ParseIP("172.16.0.2").To4(), "CloudflareWARP")
	wsl := addressRank(net.ParseIP("172.20.0.1").To4(), "vEthernet (WSL)")
	if !(wifi < warp && wifi < wsl) {
		t.Fatalf("expected Wi-Fi first, got wifi=%d warp=%d wsl=%d", wifi, warp, wsl)
	}
}

func TestSyncDecryptsRelaysAndEncrypts(t *testing.T) {
	var host *SyncHost
	host = NewSyncHost(filepath.Join(t.TempDir(), "sync.json"), func(id, body string) {
		// Stand-in for the web app: it sees plaintext and answers in plaintext.
		go host.Respond(id, `{"echo":`+body+`}`)
	})
	mux := http.NewServeMux()
	mux.HandleFunc("/ayame/sync", host.handleSync)
	srv := httptest.NewServer(withCORS(mux))
	defer srv.Close()
	token := host.Status().Token

	post := func(body []byte, header string) (*http.Response, []byte) {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/ayame/sync", bytes.NewReader(body))
		if header != "" {
			req.Header.Set("Authorization", header)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, _ := io.ReadAll(res.Body)
		return res, data
	}

	sealed, err := sealEnvelope(token, []byte(`{"protocol":2}`), aadRequest)
	if err != nil {
		t.Fatal(err)
	}
	res, out := post(sealed, "")
	if res.StatusCode != http.StatusOK {
		t.Fatalf("valid request: got %d %s", res.StatusCode, out)
	}
	if bytes.Contains(out, []byte("protocol")) {
		t.Fatal("response went out unencrypted")
	}
	plain, err := openEnvelope(token, out, aadResponse)
	if err != nil || string(plain) != `{"echo":{"protocol":2}}` {
		t.Fatalf("response: %q, %v", plain, err)
	}
	if res.Header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("missing CORS header")
	}

	// Another pairing code, a response replayed as a request, and plaintext all fail.
	other, _ := sealEnvelope("some-other-pairing-code-000", []byte(`{}`), aadRequest)
	reflected, _ := sealEnvelope(token, []byte(`{}`), aadResponse)
	for name, body := range map[string][]byte{"wrong code": other, "reflected": reflected, "plaintext": []byte(`{"protocol":2}`)} {
		if res, _ := post(body, ""); res.StatusCode != http.StatusUnauthorized {
			t.Fatalf("%s: want 401, got %d", name, res.StatusCode)
		}
	}

	// Version 1 phones (token in the header) are told to update.
	if res, _ := post([]byte(`{"protocol":1}`), "Bearer "+token); res.StatusCode != http.StatusUpgradeRequired {
		t.Fatalf("old phone: want 426, got %d", res.StatusCode)
	}
}

// Made by src/lib/syncCrypto.js (seal with a fixed iv); keeps the two
// implementations from drifting apart.
func TestEnvelopeMatchesWebApp(t *testing.T) {
	const token = "Zm9vYmFyYmF6cXV4MTIzNDU2"
	request := `{"v":2,"iv":"AQIDBAUGBwgJCgsM","data":"UAwEsRYESk3FmXcl4+sFmcWpNm5KwOJjJqeTdeZ4XsJKKEKp/ZUTDnsg3Z1hpCkHiSw="}`
	response := `{"v":2,"iv":"AQIDBAUGBwgJCgsM","data":"UAwEsRYESk3FmXcl4+sFmcWpNm5KwOJjJqeTdeZ4XsJKKOxgkBA/tnaAIYQEmmlyg9k="}`
	want := `{"protocol":2,"hello":"ayame ✓"}`

	if got, err := openEnvelope(token, []byte(request), aadRequest); err != nil || string(got) != want {
		t.Fatalf("request vector: %q, %v", got, err)
	}
	if got, err := openEnvelope(token, []byte(response), aadResponse); err != nil || string(got) != want {
		t.Fatalf("response vector: %q, %v", got, err)
	}
	if _, err := openEnvelope(token, []byte(request), aadResponse); err == nil {
		t.Fatal("a request must not open as a response")
	}
}

func TestSyncRejectsOversizedBody(t *testing.T) {
	host := NewSyncHost(filepath.Join(t.TempDir(), "sync.json"), func(id, body string) {
		t.Error("an oversized request must not reach the web app")
	})
	host.maxBody = 16
	srv := httptest.NewServer(http.HandlerFunc(host.handleSync))
	defer srv.Close()

	req, _ := http.NewRequest(http.MethodPost, srv.URL, strings.NewReader(`{"v":2,"iv":"AAAAAAAAAAAAAAAA","data":"AAAAAAAAAAAAAAAAAAAAAAAA"}`))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("want 413, got %d", res.StatusCode)
	}
}
