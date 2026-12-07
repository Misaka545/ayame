package main

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

// The whole loopback flow against a fake Google: the browser "visits" the
// redirect with a code, and the code is exchanged with the PKCE verifier.
func TestGoogleSignInLoopbackFlow(t *testing.T) {
	var challenge string
	tokenSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		sum := sha256.Sum256([]byte(r.Form.Get("code_verifier")))
		if r.Form.Get("code") != "the-code" || base64.RawURLEncoding.EncodeToString(sum[:]) != challenge {
			w.WriteHeader(400)
			json.NewEncoder(w).Encode(map[string]string{"error": "invalid_grant"})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"access_token": "at", "expires_in": 3599, "refresh_token": "rt", "scope": "s"})
	}))
	defer tokenSrv.Close()

	oldToken, oldOpen := googleTokenURL, openBrowser
	defer func() { googleTokenURL, openBrowser = oldToken, oldOpen }()
	googleTokenURL = tokenSrv.URL
	openBrowser = func(_ context.Context, u string) {
		parsed, _ := url.Parse(u)
		q := parsed.Query()
		challenge = q.Get("code_challenge")
		if q.Get("code_challenge_method") != "S256" || q.Get("access_type") != "offline" {
			t.Errorf("unexpected auth request: %s", u)
		}
		go func() {
			// A wrong state is refused and doesn't end the sign-in.
			res, err := http.Get(q.Get("redirect_uri") + "?code=evil&state=wrong")
			if err == nil {
				if res.StatusCode != http.StatusBadRequest {
					t.Errorf("wrong state answered %d", res.StatusCode)
				}
				res.Body.Close()
			}
			res, err = http.Get(q.Get("redirect_uri") + "?code=the-code&state=" + url.QueryEscape(q.Get("state")))
			if err == nil {
				res.Body.Close()
			}
		}()
	}

	tokens, err := googleSignIn(nil, "client", "secret", "scope")
	if err != nil {
		t.Fatal(err)
	}
	if tokens.AccessToken != "at" || tokens.RefreshToken != "rt" || tokens.ExpiresIn != 3599 {
		t.Fatalf("tokens = %+v", tokens)
	}
}

func TestGoogleRefreshRevoked(t *testing.T) {
	tokenSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(400)
		json.NewEncoder(w).Encode(map[string]string{"error": "invalid_grant"})
	}))
	defer tokenSrv.Close()
	old := googleTokenURL
	defer func() { googleTokenURL = old }()
	googleTokenURL = tokenSrv.URL
	_, err := (&App{}).GoogleRefresh("c", "s", "r")
	if err == nil || err.Error() != signedOutMessage {
		t.Fatalf("err = %v", err)
	}
}
