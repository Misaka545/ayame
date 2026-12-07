package main

// Google sign-in for the Drive cover archive: OAuth 2.0 for installed apps.
// The system browser opens Google's sign-in page, which sends the result to a
// one-time listener on 127.0.0.1 (loopback redirect); PKCE ties the answer to
// this request. Tokens go back to the web app, which stores them locally and
// calls Drive itself.

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// GoogleTokens is what Google's token endpoint returned.
type GoogleTokens struct {
	AccessToken  string `json:"accessToken"`
	ExpiresIn    int    `json:"expiresIn"`
	RefreshToken string `json:"refreshToken,omitempty"`
	Scope        string `json:"scope"`
}

// Replaced in tests.
var (
	googleAuthURL  = "https://accounts.google.com/o/oauth2/v2/auth"
	googleTokenURL = "https://oauth2.googleapis.com/token"
	openBrowser    = func(ctx context.Context, u string) { runtime.BrowserOpenURL(ctx, u) }
)

const signInTimeout = 5 * time.Minute

var signInMu sync.Mutex

func randomURLSafe(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

const doneHTML = `<!doctype html><meta charset="utf-8"><title>Ayame</title>
<body style="font-family:system-ui,sans-serif;background:#0f1012;color:#f4efea;display:grid;place-items:center;height:90vh;margin:0">
<div style="text-align:center"><h2 style="font-weight:600">%s</h2><p style="color:#a3a19c">%s</p></div>`

// GoogleSignIn runs the browser sign-in and returns the tokens.
func (a *App) GoogleSignIn(clientID, clientSecret, scope string) (GoogleTokens, error) {
	return googleSignIn(a.ctx, clientID, clientSecret, scope)
}

func googleSignIn(ctx context.Context, clientID, clientSecret, scope string) (GoogleTokens, error) {
	if clientID == "" {
		return GoogleTokens{}, errors.New("Google sign-in isn't set up in this build.")
	}
	if !signInMu.TryLock() {
		return GoogleTokens{}, errors.New("A Google sign-in is already open in your browser.")
	}
	defer signInMu.Unlock()

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return GoogleTokens{}, fmt.Errorf("could not start sign-in: %w", err)
	}
	redirect := fmt.Sprintf("http://127.0.0.1:%d/callback", ln.Addr().(*net.TCPAddr).Port)
	verifier := randomURLSafe(32)
	sum := sha256.Sum256([]byte(verifier))
	state := randomURLSafe(16)

	type outcome struct {
		code string
		err  error
	}
	result := make(chan outcome, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if q.Get("state") != state {
			http.Error(w, "This sign-in link is not for this request.", http.StatusBadRequest)
			return
		}
		var out outcome
		if e := q.Get("error"); e != "" {
			out.err = errors.New("Google sign-in was cancelled.")
			if e != "access_denied" {
				out.err = fmt.Errorf("Google sign-in failed (%s).", e)
			}
			fmt.Fprintf(w, doneHTML, "Not connected", html.EscapeString(out.err.Error())+" You can close this tab.")
		} else {
			out.code = q.Get("code")
			fmt.Fprintf(w, doneHTML, "Connected", "You can close this tab and go back to Ayame.")
		}
		select {
		case result <- out:
		default:
		}
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(ln)
	defer srv.Close()

	q := url.Values{
		"client_id":             {clientID},
		"redirect_uri":          {redirect},
		"response_type":         {"code"},
		"scope":                 {scope},
		"code_challenge":        {base64.RawURLEncoding.EncodeToString(sum[:])},
		"code_challenge_method": {"S256"},
		"state":                 {state},
		"access_type":           {"offline"},
		"prompt":                {"consent"},
	}
	openBrowser(ctx, googleAuthURL+"?"+q.Encode())

	var out outcome
	select {
	case out = <-result:
	case <-time.After(signInTimeout):
		return GoogleTokens{}, errors.New("Google sign-in timed out. Try again.")
	}
	if out.err != nil {
		return GoogleTokens{}, out.err
	}
	if ctx != nil {
		runtime.WindowUnminimise(ctx)
		runtime.WindowShow(ctx)
	}
	return tokenRequest(url.Values{
		"code":          {out.code},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"redirect_uri":  {redirect},
		"grant_type":    {"authorization_code"},
		"code_verifier": {verifier},
	})
}

// GoogleRefresh trades a refresh token for a new access token.
func (a *App) GoogleRefresh(clientID, clientSecret, refreshToken string) (GoogleTokens, error) {
	return tokenRequest(url.Values{
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"refresh_token": {refreshToken},
		"grant_type":    {"refresh_token"},
	})
}

// The error text for a refresh token that no longer works (revoked or
// expired); the web app checks for it and asks the user to connect again.
const signedOutMessage = "google-signed-out"

func tokenRequest(form url.Values) (GoogleTokens, error) {
	client := &http.Client{Timeout: 30 * time.Second}
	res, err := client.Post(googleTokenURL, "application/x-www-form-urlencoded", strings.NewReader(form.Encode()))
	if err != nil {
		return GoogleTokens{}, errors.New("Can't reach Google. Check your internet connection.")
	}
	defer res.Body.Close()
	var body struct {
		AccessToken  string `json:"access_token"`
		ExpiresIn    int    `json:"expires_in"`
		RefreshToken string `json:"refresh_token"`
		Scope        string `json:"scope"`
		Error        string `json:"error"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(nil, res.Body, 1<<20)).Decode(&body); err != nil {
		return GoogleTokens{}, fmt.Errorf("Google sent an unreadable answer (%d).", res.StatusCode)
	}
	if body.Error == "invalid_grant" {
		return GoogleTokens{}, errors.New(signedOutMessage)
	}
	if res.StatusCode != http.StatusOK || body.AccessToken == "" {
		return GoogleTokens{}, fmt.Errorf("Google sign-in failed (%s).", body.Error)
	}
	return GoogleTokens{AccessToken: body.AccessToken, ExpiresIn: body.ExpiresIn, RefreshToken: body.RefreshToken, Scope: body.Scope}, nil
}
