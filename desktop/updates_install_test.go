package main

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestDownloadChecksTheChecksum(t *testing.T) {
	body := []byte("installer bytes")
	sum := sha256.Sum256(body)
	good := hex.EncodeToString(sum[:])
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/setup.exe.sha256":
			w.Write([]byte(good + "  setup.exe\n"))
		case "/setup.exe":
			w.Write(body)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	client := srv.Client()

	want, err := fetchChecksum(client, srv.URL+"/setup.exe.sha256")
	if err != nil || want != good {
		t.Fatalf("checksum %q, %v", want, err)
	}
	if _, err := fetchChecksum(client, srv.URL+"/missing.sha256"); err == nil {
		t.Fatal("a missing checksum should fail")
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "setup.exe")
	var last int
	if err := download(client, srv.URL+"/setup.exe", path, want, func(p int) { last = p }); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(path); string(got) != string(body) || last != 100 {
		t.Fatalf("saved %q, progress %d", got, last)
	}

	bad := filepath.Join(dir, "bad.exe")
	if err := download(client, srv.URL+"/setup.exe", bad, "00"+good[2:], nil); err == nil {
		t.Fatal("a mismatched download should fail")
	}
	if _, err := os.Stat(bad); !os.IsNotExist(err) {
		t.Fatal("a mismatched download should leave nothing behind")
	}
	if _, err := os.Stat(bad + ".part"); !os.IsNotExist(err) {
		t.Fatal("a mismatched download should leave no partial file")
	}
}
