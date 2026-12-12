package main

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLatestReleaseReadsTheRedirect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodHead {
			t.Errorf("method %s, want HEAD", r.Method)
		}
		http.Redirect(w, r, "/Misaka545/ayame/releases/tag/v1.2.3", http.StatusFound)
	}))
	defer srv.Close()

	got, err := latestRelease(srv.URL + "/Misaka545/ayame/releases/latest")
	if err != nil {
		t.Fatal(err)
	}
	if want := srv.URL + "/Misaka545/ayame/releases/tag/v1.2.3"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestLatestReleaseErrors(t *testing.T) {
	for status, want := range map[int]string{
		http.StatusTooManyRequests: "github-busy",
		http.StatusNotFound:        "GitHub answered 404.",
	} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(status)
		}))
		_, err := latestRelease(srv.URL)
		srv.Close()
		if err == nil || err.Error() != want {
			t.Errorf("status %d: got %v, want %q", status, err, want)
		}
	}
}
