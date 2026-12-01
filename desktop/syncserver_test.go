package main

import (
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

func TestSyncRequiresTokenAndRelaysBody(t *testing.T) {
	var host *SyncHost
	host = NewSyncHost(filepath.Join(t.TempDir(), "sync.json"), func(id, body string) {
		// Stand-in for the web app: echo the request back as the response.
		go host.Respond(id, `{"echo":`+body+`}`)
	})
	mux := http.NewServeMux()
	mux.HandleFunc("/ayame/sync", host.handleSync)
	srv := httptest.NewServer(withCORS(mux))
	defer srv.Close()

	post := func(token string) (*http.Response, string) {
		req, _ := http.NewRequest(http.MethodPost, srv.URL+"/ayame/sync", strings.NewReader(`{"protocol":1}`))
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		data, _ := io.ReadAll(res.Body)
		return res, string(data)
	}

	if res, _ := post("not-the-token-000000"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong token: want 401, got %d", res.StatusCode)
	}
	res, body := post(host.Status().Token)
	if res.StatusCode != http.StatusOK || body != `{"echo":{"protocol":1}}` {
		t.Fatalf("valid token: got %d %q", res.StatusCode, body)
	}
	if res.Header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatal("missing CORS header")
	}
}

func TestSyncRejectsOversizedBody(t *testing.T) {
	host := NewSyncHost(filepath.Join(t.TempDir(), "sync.json"), func(id, body string) {
		t.Error("an oversized request must not reach the web app")
	})
	host.maxBody = 16
	srv := httptest.NewServer(http.HandlerFunc(host.handleSync))
	defer srv.Close()

	req, _ := http.NewRequest(http.MethodPost, srv.URL, strings.NewReader(`{"protocol":1,"changes":{"items":[]}}`))
	req.Header.Set("Authorization", "Bearer "+host.Status().Token)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusRequestEntityTooLarge {
		t.Fatalf("want 413, got %d", res.StatusCode)
	}
}
